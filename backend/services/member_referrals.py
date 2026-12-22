"""Member-to-member referral attribution and one-time paid signup rewards."""

import logging
from datetime import datetime, timezone

from utils.phone import normalize_phone

logger = logging.getLogger(__name__)


def clean_code(value: str) -> str:
    return (value or '').strip().upper()[:32]


async def valid_referrer(db, code: str, *, new_phone: str = ''):
    code = clean_code(code)
    if not code:
        return None
    if await db.member_points.count_documents({'referral_code': code}) != 1:
        return None
    points = await db.member_points.find_one({'referral_code': code}, {'_id': 0, 'member_id': 1})
    if not points:
        return None
    member = await db.members.find_one({'id': points['member_id']}, {'_id': 0, 'id': 1, 'phone': 1})
    if not member:
        return None
    candidate_phone = normalize_phone(new_phone)
    if candidate_phone and candidate_phone == normalize_phone(member.get('phone')):
        return None
    return member


async def award_paid_referral(db, invoice: dict) -> bool:
    """Award once after the referred member's first paid non-product invoice."""
    member_id = invoice.get('member_id')
    if not member_id or invoice.get('status') != 'paid' or not any(
        not item.get('is_product') for item in (invoice.get('items') or [])
    ):
        return False
    member = await db.members.find_one({'id': member_id}, {'_id': 0, 'id': 1, 'phone': 1})
    if not member:
        return False
    request = None
    if invoice.get('registration_request_id'):
        request = await db.registration_requests.find_one(
            {'id': invoice['registration_request_id']},
            {'_id': 0, 'member_referral_code': 1, 'customer_phone': 1},
        )
    code = (request or {}).get('member_referral_code')
    if request and code and normalize_phone(request.get('customer_phone')) != normalize_phone(member.get('phone')):
        return False
    pending = await db.member_points.find_one({'member_id': member_id}, {'_id': 0, 'referred_by': 1})
    if code:
        referrer = await valid_referrer(db, code, new_phone=member.get('phone'))
    elif pending and pending.get('referred_by'):
        referrer = await db.members.find_one(
            {'id': pending['referred_by']}, {'_id': 0, 'id': 1, 'phone': 1})
        if referrer and normalize_phone(referrer.get('phone')) == normalize_phone(member.get('phone')):
            referrer = None
    else:
        return False
    if not referrer or referrer['id'] == member_id:
        return False
    paid_subscriptions = await db.invoices.count_documents({
        'member_id': member_id, 'status': 'paid',
        'items': {'$elemMatch': {'is_product': {'$ne': True}}},
    })
    if paid_subscriptions != 1:
        return False
    settings = await db.loyalty_settings.find_one({'type': 'points'}, {'_id': 0, 'referral_points': 1}) or {}
    points = max(0, int(settings.get('referral_points', 200)))
    now = datetime.now(timezone.utc).isoformat()
    result = await db.member_points.update_one(
        {'member_id': referrer['id'], 'awarded_referral_members': {'$ne': member_id}},
        {'$inc': {'total_points': points, 'available_points': points, 'referral_count': 1},
         '$addToSet': {'awarded_referral_members': member_id}},
    )
    if not result.modified_count:
        return False
    await db.member_points.update_one(
        {'member_id': member_id}, {'$set': {'referred_by': referrer['id']}}, upsert=True,
    )
    await db.points_history.update_one(
        {'member_id': referrer['id'], 'action_type': 'referral', 'referral_member_id': member_id},
        {'$setOnInsert': {'points': points, 'description_ar': 'مكافأة إحالة اشتراك جديد',
                          'description_en': 'New paid member referral', 'created_at': now}},
        upsert=True,
    )
    await db.member_notifications.insert_one({
        'member_id': referrer['id'], 'title_ar': 'مكافأة إحالة جديدة',
        'title_en': 'New referral reward',
        'message_ar': f'تمت إضافة {points} نقطة بعد دفع اشتراك العضو الذي أحلته.',
        'message_en': f'{points} points were added after your referred member paid for a subscription.',
        'type': 'loyalty', 'is_read': False, 'created_at': now,
    })
    logger.info('Paid member referral awarded invoice=%s referrer=%s', invoice.get('id'), referrer['id'])
    return True
