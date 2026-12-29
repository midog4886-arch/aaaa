"""Staff renewal follow-up and level waiting lists, scoped to tenant and branch."""
from datetime import date, datetime, timezone
from typing import Optional, Literal
import uuid
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from .common import db, get_current_user
from utils.auth import require_permission, resolve_branch_filter
from utils.phone import normalize_phone, phone_lookup_values

router = APIRouter(prefix='/operations', tags=['Operations follow-up'])


async def scoped(collection, entity_id, user):
    query = {'id': entity_id}
    branch = resolve_branch_filter(user)
    if branch:
        query['branch_id'] = branch
    row = await collection.find_one(query, {'_id': 0})
    if not row:
        raise HTTPException(404, 'العنصر غير موجود في الفرع المتاح')
    return row


class Followup(BaseModel):
    status: Literal['pending', 'contacted', 'promised', 'renewed', 'closed'] = 'pending'
    next_date: Optional[date] = None
    notes: str = Field(default='', max_length=2000)


@router.get('/renewals/{member_id}')
async def get_followup(member_id: str, user=Depends(get_current_user)):
    await require_permission(user, 'renewals')
    member = await scoped(db.members, member_id, user)
    return member.get('renewal_followup') or {}


@router.put('/renewals/{member_id}')
async def save_followup(member_id: str, payload: Followup, user=Depends(get_current_user)):
    await require_permission(user, 'renewals')
    member = await scoped(db.members, member_id, user)
    actor = await db.users.find_one({'id': user['user_id']}, {'_id': 0, 'name': 1, 'username': 1}) or {}
    record = {'status': payload.status, 'next_date': payload.next_date.isoformat() if payload.next_date else None,
              'notes': payload.notes, 'owner_id': user['user_id'], 'owner_name': actor.get('name') or actor.get('username') or user.get('username'),
              'updated_at': datetime.now(timezone.utc).isoformat()}
    await db.members.update_one({'id': member_id, 'branch_id': member.get('branch_id')}, {'$set': {'renewal_followup': record}})
    return record


def capacity_summary(level):
    ids = {entry if isinstance(entry, str) else entry.get('member_id') or entry.get('id') for entry in level.get('members', []) if isinstance(entry, (str, dict))}
    ids.discard(None)
    ids.discard('')
    name = str(level.get('activity_name') or '')
    default = 6 if 'سباح' in name or 'swim' in name.lower() else 10
    try:
        maximum = max(1, int(level.get('capacity') or default))
    except (TypeError, ValueError):
        maximum = default
    return {'used': len(ids), 'capacity': maximum, 'available': max(0, maximum - len(ids)), 'full': len(ids) >= maximum}


@router.get('/groups')
async def groups(branch_filter: Optional[str] = None, user=Depends(get_current_user)):
    await require_permission(user, 'levels')
    branch = resolve_branch_filter(user, branch_filter)
    query = {'branch_id': branch} if branch else {}
    rows = await db.levels.find(query, {'_id': 0, 'id': 1, 'activity_name': 1, 'custom_name': 1, 'level_number': 1, 'branch_id': 1, 'members': 1, 'capacity': 1, 'waiting_list': 1, 'time_slot': 1, 'days': 1}).to_list(None)
    return [{**{key: value for key, value in row.items() if key != 'members'}, **capacity_summary(row)} for row in rows]


class WaitingMember(BaseModel):
    member_id: str = Field(min_length=1, max_length=100)


@router.post('/groups/{level_id}/waiting')
async def add_waiting(level_id: str, payload: WaitingMember, user=Depends(get_current_user)):
    await require_permission(user, 'levels')
    level = await scoped(db.levels, level_id, user)
    member = await db.members.find_one({'branch_id': level.get('branch_id'), '$or': [{'id': payload.member_id}, {'member_code': payload.member_id}]}, {'_id': 0})
    if not member:
        raise HTTPException(404, 'رقم العضوية غير موجود في فرع المجموعة')
    if member.get('branch_id') != level.get('branch_id'):
        raise HTTPException(400, 'العضو والمجموعة يجب أن يكونا في الفرع نفسه')
    existing = {entry if isinstance(entry, str) else entry.get('member_id') or entry.get('id') for entry in level.get('members', []) if isinstance(entry, (str, dict))}
    member_id = member['id']
    if member_id in existing:
        raise HTTPException(409, 'العضو مسجل بالفعل في المجموعة')
    record = {'member_id': member_id, 'name': member.get('name_ar') or member.get('name'), 'created_at': datetime.now(timezone.utc).isoformat(), 'created_by': user['user_id']}
    result = await db.levels.update_one({'id': level_id, 'branch_id': level.get('branch_id'), 'waiting_list.member_id': {'$ne': member_id}}, {'$push': {'waiting_list': record}})
    if not result.modified_count:
        raise HTTPException(409, 'العضو موجود بالفعل في قائمة الانتظار')
    return record


@router.delete('/groups/{level_id}/waiting/{member_id}')
async def remove_waiting(level_id: str, member_id: str, user=Depends(get_current_user)):
    await require_permission(user, 'levels')
    level = await scoped(db.levels, level_id, user)
    await db.levels.update_one({'id': level_id, 'branch_id': level.get('branch_id')}, {'$pull': {'waiting_list': {'member_id': member_id}}})
    return {'success': True}


class FutureActivityWaiting(BaseModel):
    member_id: Optional[str] = Field(default=None, max_length=100)
    name: str = Field(min_length=2, max_length=150)
    phone: str = Field(min_length=7, max_length=30)
    activity_id: Optional[str] = Field(default=None, max_length=100)
    activity_name: Optional[str] = Field(default=None, max_length=150)
    start_date: Optional[date] = None
    branch_id: Optional[str] = None
    notes: str = Field(default='', max_length=500)


def attach_waiting_invoice_matches(rows, invoices, can_view_invoices):
    """Flag later invoices for the same branch and normalized customer phone."""
    latest_by_phone = {}
    for invoice in invoices:
        phone = normalize_phone(invoice.get('customer_phone'))
        branch = invoice.get('branch_id')
        if not phone or not branch:
            continue
        key = (branch, phone)
        if key not in latest_by_phone or (invoice.get('created_at') or '') > (latest_by_phone[key].get('created_at') or ''):
            latest_by_phone[key] = invoice

    for row in rows:
        invoice = latest_by_phone.get((row.get('branch_id'), normalize_phone(row.get('phone'))))
        row['invoice_match'] = None
        if not invoice or (invoice.get('created_at') or '') < (row.get('created_at') or ''):
            continue
        row['invoice_match'] = {'found': True}
        if can_view_invoices:
            row['invoice_match'].update({
                'id': invoice.get('id'),
                'invoice_number': invoice.get('invoice_number'),
                'created_at': invoice.get('created_at'),
            })
    return rows


@router.get('/future-activities/waiting')
async def future_activity_waiting(branch_filter: Optional[str] = None, user=Depends(get_current_user)):
    await require_permission(user, 'activities')
    branch = resolve_branch_filter(user, branch_filter)
    query = {'branch_id': branch} if branch else {}
    rows = await db.future_activity_waiting.find(query, {'_id': 0}).sort('created_at', -1).to_list(1000)
    phone_values = list({value for row in rows for value in phone_lookup_values(row.get('phone'))})
    branch_ids = list({row.get('branch_id') for row in rows if row.get('branch_id')})
    invoices = []
    if phone_values and branch_ids:
        invoice_query = {
            'branch_id': {'$in': branch_ids},
            'customer_phone': {'$in': phone_values},
            'created_at': {'$gte': min((row.get('created_at') or '') for row in rows)},
        }
        invoices = await db.invoices.find(invoice_query, {
            '_id': 0, 'id': 1, 'invoice_number': 1, 'branch_id': 1,
            'customer_phone': 1, 'created_at': 1,
        }).to_list(None)
    can_view_invoices = bool(user.get('is_admin'))
    if not can_view_invoices and invoices:
        account = await db.users.find_one({'id': user['user_id']}, {'_id': 0, 'permissions': 1}) or {}
        can_view_invoices = 'invoices' in (account.get('permissions') or [])
    return attach_waiting_invoice_matches(rows, invoices, can_view_invoices)


@router.post('/future-activities/waiting')
async def add_future_activity_waiting(payload: FutureActivityWaiting, user=Depends(get_current_user)):
    await require_permission(user, 'activities')
    if payload.start_date and payload.start_date < date.today():
        raise HTTPException(400, 'تاريخ البداية يجب أن يكون اليوم أو بعده')
    branch = resolve_branch_filter(user, payload.branch_id)
    if not branch:
        raise HTTPException(400, 'اختر الفرع أولًا')
    phone = ''.join(ch for ch in payload.phone if ch.isdigit())
    if len(phone) < 7 or len(phone) > 15:
        raise HTTPException(400, 'رقم الجوال غير صحيح')
    member = None
    if payload.member_id:
        member = await db.members.find_one({'branch_id': branch, '$or': [{'id': payload.member_id}, {'member_code': payload.member_id}]}, {'_id': 0, 'id': 1, 'member_code': 1})
        if not member:
            raise HTTPException(404, 'رقم العضوية غير موجود في الفرع')
    activity = None
    if payload.activity_id:
        activity = await db.activities.find_one({'id': payload.activity_id, '$or': [{'branch_id': branch}, {'branch_id': None}, {'branch_id': {'$exists': False}}]}, {'_id': 0, 'id': 1, 'name': 1, 'name_ar': 1})
        if not activity:
            raise HTTPException(404, 'النشاط غير موجود في الفرع')
    activity_name = (activity.get('name_ar') or activity.get('name')) if activity else (payload.activity_name or '').strip()
    if not activity_name:
        raise HTTPException(400, 'اختر النشاط أو اكتب اسم نشاط جديد')
    activity_key = activity['id'] if activity else f"manual:{activity_name.casefold()}"
    key = f"{branch}:{phone}:{activity_key}:{payload.start_date.isoformat() if payload.start_date else 'undated'}"
    record = {'id': str(uuid.uuid4()), 'branch_id': branch, 'member_id': member['id'] if member else None, 'member_code': (member.get('member_code') or '') if member else '', 'member_name': payload.name.strip(), 'phone': phone, 'activity_id': activity['id'] if activity else None, 'activity_name': activity_name, 'start_date': payload.start_date.isoformat() if payload.start_date else None, 'notes': payload.notes.strip(), 'created_at': datetime.now(timezone.utc).isoformat(), 'created_by': user['user_id']}
    result = await db.future_activity_waiting.update_one({'_id': key}, {'$setOnInsert': record}, upsert=True)
    if not result.upserted_id:
        raise HTTPException(409, 'رقم الجوال موجود بالفعل في قائمة انتظار هذا النشاط والتاريخ')
    return record


@router.delete('/future-activities/waiting/{entry_id}')
async def remove_future_activity_waiting(entry_id: str, user=Depends(get_current_user)):
    await require_permission(user, 'activities')
    branch = resolve_branch_filter(user)
    query = {'id': entry_id}
    if branch:
        query['branch_id'] = branch
    result = await db.future_activity_waiting.delete_one(query)
    if not result.deleted_count:
        raise HTTPException(404, 'طلب الانتظار غير موجود')
    return {'success': True}
