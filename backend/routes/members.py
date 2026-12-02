"""Members routes"""
from fastapi import APIRouter, HTTPException, Depends, Body, Query
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any, Literal
import logging
import re
import uuid
from datetime import datetime, timezone

from .common import db, get_current_user
from utils.auth import require_branch_scope, resolve_branch_filter, require_permission, require_any_permission
from utils.sequences import get_branch_seq_start
from utils.member_code import generate_member_code
from utils.cache import cache_invalidate, invalidate_dashboard_caches
from utils.phone import normalize_phone, phone_lookup_values

router = APIRouter(prefix="/members", tags=["members"])
logger = logging.getLogger(__name__)


class SessionTransferRequest(BaseModel):
    recipient_id: str
    sessions: int = Field(gt=0, strict=True)
    reason: str = Field(min_length=1, max_length=500)
    preview_token: Optional[str] = None


@router.get("/{member_id}/session-transfers")
async def get_member_session_transfers(member_id: str, current_user: dict = Depends(get_current_user)):
    """Show the member's incoming and outgoing session transfers."""
    member = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0, "id": 1})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    rows = await db.session_transfers.find(
        {"$or": [{"sender_id": member_id}, {"recipient_id": member_id}]},
        {"_id": 0, "id": 1, "sender_id": 1, "recipient_id": 1,
         "sender_name": 1, "recipient_name": 1, "activity_name": 1,
         "sessions": 1, "reason": 1, "created_at": 1, "end_date": 1,
         "added_dates": 1,
         "sender_before": 1, "sender_after": 1,
         "recipient_before": 1, "recipient_after": 1},
    ).sort("created_at", -1).limit(200).to_list(200)
    return rows


@router.post("/{member_id}/activities/{activity_id}/session-transfer/{action}")
async def transfer_sessions(member_id: str, activity_id: str, action: Literal["preview", "confirm"],
                            data: SessionTransferRequest, current_user: dict = Depends(get_current_user)):
    await require_permission(current_user, "members-edit")
    from utils.session_transfers import preview, confirm
    sender = _scoped_member_query(member_id, current_user)
    recipient = _scoped_member_query(data.recipient_id, current_user)
    if action == "preview":
        return (await preview(db, sender, recipient, activity_id, data.model_dump()))[-1]
    result = await confirm(db, sender, recipient, activity_id, data.model_dump(), current_user)
    invalidate_dashboard_caches()
    return result

# ============ MODELS ============

class MemberActivity(BaseModel):
    activity_id: str
    activity_name: str
    start_date: str
    end_date: str
    fee: Optional[float] = 0
    status: str = "active"
    coach_id: Optional[str] = ""
    level_id: Optional[str] = ""
    schedule: Optional[str] = ""
    training_days: Optional[List[str]] = []
    training_time: Optional[str] = ""
    day_times: Optional[Dict[str, str]] = {}
    source: Optional[str] = ""
    source_id: Optional[str] = ""

class MemberCreate(BaseModel):
    name: str = ""
    name_ar: str
    phone: str
    email: Optional[str] = ""
    date_of_birth: Optional[str] = ""
    age: Optional[int] = 0
    gender: Optional[str] = ""
    address: Optional[str] = ""
    guardian_name: Optional[str] = ""
    guardian_name_ar: Optional[str] = ""
    guardian_phone: Optional[str] = ""
    nationality: Optional[str] = ""
    activities: List[MemberActivity] = []
    notes: Optional[str] = ""
    preferred_language: Optional[str] = "ar"
    branch_id: Optional[str] = None
    marketer_id: Optional[str] = ""
    is_vip: Optional[bool] = False


class InvoiceMemberCreate(MemberCreate):
    preferred_language: Literal["ar", "en"]

class MemberUpdate(BaseModel):
    name: Optional[str] = None
    name_ar: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    date_of_birth: Optional[str] = None
    age: Optional[int] = None
    gender: Optional[str] = None
    address: Optional[str] = None
    guardian_name: Optional[str] = None
    guardian_name_ar: Optional[str] = None
    guardian_phone: Optional[str] = None
    nationality: Optional[str] = None
    activities: Optional[List[MemberActivity]] = None
    notes: Optional[str] = None
    marked: Optional[bool] = None
    preferred_language: Optional[str] = None
    is_vip: Optional[bool] = None


class MemberNoteCreate(BaseModel):
    text: str = Field(min_length=1, max_length=5000)

class Member(BaseModel):
    id: str = ""
    member_code: Optional[str] = ""
    name: str = ""
    name_ar: str = ""
    phone: str = ""
    email: Optional[str] = ""
    date_of_birth: Optional[str] = ""
    age: Optional[int] = 0
    gender: Optional[str] = ""
    address: Optional[str] = ""
    guardian_name: Optional[str] = ""
    guardian_name_ar: Optional[str] = ""
    guardian_phone: Optional[str] = ""
    nationality: Optional[str] = ""
    activities: List[MemberActivity] = []
    notes: Optional[str] = ""
    notes_history: List[Dict[str, Any]] = []
    marked: bool = False
    status: str = "active"
    branch_id: Optional[str] = None
    created_at: str = ""
    card_printed_at: Optional[str] = None
    card_print_requested_at: Optional[str] = None
    preferred_language: Optional[str] = "ar"
    is_vip: bool = False

class MemberTransferRequest(BaseModel):
    new_branch_id: str
    transfer_date: Optional[str] = None

class MemberBulkTransferRequest(BaseModel):
    member_ids: List[str] = []
    new_branch_id: str
    transfer_date: Optional[str] = None

# ============ ROUTES ============

@router.get("/daily-new-cards")
async def get_daily_new_member_cards(
    date: Optional[str] = None,
    search: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    if not current_user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")

    try:
        target_date = (date or datetime.now(timezone.utc).strftime("%Y-%m-%d")).strip()
        datetime.strptime(target_date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD")

    search_term = (search or "").strip()
    start_iso = f"{target_date}T00:00:00"
    end_iso = f"{target_date}T23:59:59.999999"
    renewal_members: List[Dict[str, Any]] = []
    if search_term:
        # Name search spans ALL dates: staff often need to reprint a card
        # without knowing the member's registration day.
        rx = {"$regex": re.escape(search_term), "$options": "i"}
        query = {"$or": [
            {"name_ar": rx},
            {"name": rx},
            {"member_code": rx},
            {"phone": rx},
        ]}
        members = await db.members.find(query, {"_id": 0, "photo": 0}).sort("created_at", -1).to_list(200)
    else:
        query = {"created_at": {"$gte": start_iso, "$lte": end_iso}}
        members = await db.members.find(query, {"_id": 0, "photo": 0}).sort("created_at", 1).to_list(5000)

        # ---- Same-day renewals ----
        # Renewing never creates a member doc (paying a subscription invoice
        # merges the new dates into the EXISTING member's activities), so the
        # created_at query above can never show a renewal. Surface members
        # whose subscription invoice was PAID on the target day so staff can
        # see them and reprint their card with the new dates. Product-only
        # invoices don't count, and refunds live in db.credit_notes, so a
        # "paid" invoice here is a real subscription payment.
        inv_query = {"status": "paid", "$or": [
            {"paid_at": {"$gte": start_iso, "$lte": end_iso}},
            # Legacy invoices paid before the paid_at field existed
            # ({"paid_at": None} matches missing AND explicit-null).
            {"paid_at": None, "created_at": {"$gte": start_iso, "$lte": end_iso}},
        ]}
        inv_docs = await db.invoices.find(
            inv_query,
            {"_id": 0, "id": 1, "invoice_number": 1, "member_id": 1, "items": 1, "paid_at": 1, "created_at": 1},
        ).to_list(3000)

        new_today_ids = {m.get("id") for m in members}
        renewal_info: Dict[str, Dict[str, Any]] = {}
        for inv in inv_docs:
            primary_mid = inv.get("member_id")
            renewed_at = inv.get("paid_at") or inv.get("created_at") or ""
            inv_no = inv.get("invoice_number") or ""
            for item in (inv.get("items") or []):
                if item.get("is_product"):
                    continue
                mid = item.get("member_id") or primary_mid
                if not mid or mid in new_today_ids:
                    continue  # brand-new member: already in the "new" list
                slot = renewal_info.setdefault(
                    mid, {"items": [], "renewed_at": "", "invoice_numbers": []}
                )
                slot["items"].append({
                    "activity_name": item.get("activity_name") or "",
                    "start_date": item.get("start_date") or "",
                    "end_date": item.get("end_date") or "",
                })
                if renewed_at > slot["renewed_at"]:
                    slot["renewed_at"] = renewed_at
                if inv_no and inv_no not in slot["invoice_numbers"]:
                    slot["invoice_numbers"].append(inv_no)

        if renewal_info:
            ren_docs = await db.members.find(
                {"id": {"$in": list(renewal_info.keys())}},
                {"_id": 0, "photo": 0},
            ).to_list(5000)
            for m in ren_docs:
                created = m.get("created_at") or ""
                if start_iso <= created <= end_iso:
                    continue  # created today => "new member", not a renewal
                info = renewal_info.get(m.get("id")) or {}
                m["renewal_items"] = info.get("items") or []
                m["renewed_at"] = info.get("renewed_at") or ""
                m["renewal_invoices"] = info.get("invoice_numbers") or []
                renewal_members.append(m)
            renewal_members.sort(key=lambda x: x.get("renewed_at") or "")

    all_card_members = members + renewal_members
    activity_ids = list({a.get("activity_id") for m in all_card_members for a in (m.get("activities") or []) if a.get("activity_id")})
    activities_en_map = {}
    if activity_ids:
        act_docs = await db.activities.find({"id": {"$in": activity_ids}}, {"_id": 0, "id": 1, "name": 1}).to_list(1000)
        activities_en_map = {a["id"]: a.get("name") or "" for a in act_docs}
    for m in all_card_members:
        for a in (m.get("activities") or []):
            a["activity_name_en"] = activities_en_map.get(a.get("activity_id")) or ""

    branches = await db.branches.find({}, {"_id": 0, "id": 1, "name": 1, "name_ar": 1, "phone": 1}).to_list(500)
    branch_map = {b["id"]: b for b in branches}

    def _group_by_branch(member_list):
        grouped: Dict[str, Dict[str, Any]] = {}
        for m in member_list:
            bid = m.get("branch_id") or "__no_branch__"
            if bid not in grouped:
                b = branch_map.get(bid, {})
                grouped[bid] = {
                    "branch_id": bid,
                    "branch_name": b.get("name_ar") or b.get("name") or ("بدون فرع" if bid == "__no_branch__" else bid),
                    "branch_phone": b.get("phone") or "",
                    "members": [],
                }
            grouped[bid]["members"].append(m)
        return sorted(grouped.values(), key=lambda g: g["branch_name"])

    branch_summaries = _group_by_branch(members)
    renewal_branch_summaries = _group_by_branch(renewal_members)

    return {
        "date": target_date,
        "total_members": len(members),
        "total_branches": len([g for g in branch_summaries if g["members"]]),
        "branches": branch_summaries,
        "members": members,
        "total_renewals": len(renewal_members),
        "renewal_branches": renewal_branch_summaries,
        "renewal_members": renewal_members,
    }


PHONE_MASK_CHAR = "•"


def _mask_phone(phone):
    """Mask a phone number keeping the first 3 and last 2 digits, e.g.
    ``0551991992`` -> ``055•••••92``. Empty/short values are returned as-is
    (nothing meaningful to hide)."""
    if not phone:
        return phone
    p = str(phone).strip()
    if len(p) <= 5:
        return p
    return p[:3] + PHONE_MASK_CHAR * (len(p) - 5) + p[-2:]


async def _can_view_member_phones(current_user: dict) -> bool:
    """True if the caller may see full member phone numbers.

    Admins always can. Non-admins need the ``member-phones`` permission on
    their user document. Fails closed (hidden) when unsure.
    """
    if current_user.get("is_admin", False):
        return True
    user_doc = await db.users.find_one(
        {"id": current_user.get("user_id")}, {"_id": 0, "permissions": 1}
    )
    perms = (user_doc or {}).get("permissions") or []
    return "member-phones" in perms


@router.get("")
async def get_members(
    activity_id: Optional[str] = None,
    coach_id: Optional[str] = None,
    status: Optional[str] = None,
    branch_filter: Optional[str] = None,
    search: Optional[str] = None,
    exclude_photo: bool = False,
    picker_only: bool = False,
    current_user: dict = Depends(get_current_user)
):
    """Get all members with optional filters"""
    query = {}

    # Branch filtering — fail-closed for non-admins without a branch_id
    effective_branch = resolve_branch_filter(current_user, branch_filter)
    if effective_branch:
        query["branch_id"] = effective_branch
    
    # Activity filter - only show members with active (non-expired) subscriptions
    if activity_id:
        from datetime import datetime, timezone
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        elem_match = {"activity_id": activity_id, "end_date": {"$gte": today_str}}
        if status:
            elem_match["status"] = status
        query["activities"] = {"$elemMatch": elem_match}
    elif status:
        query["activities.status"] = status
    
    # Coach filter
    if coach_id:
        query["activities.coach_id"] = coach_id
    
    # Search filter
    if search:
        query["$or"] = [
            {"name_ar": {"$regex": search, "$options": "i"}},
            {"name": {"$regex": search, "$options": "i"}},
            {"phone": {"$regex": search, "$options": "i"}},
            {"member_code": {"$regex": search, "$options": "i"}}
        ]
    
    projection = {"_id": 0, "photo": 0} if exclude_photo else {"_id": 0}
    if picker_only:
        projection = {"_id": 0, "id": 1, "name": 1, "name_ar": 1,
                      "member_code": 1, "phone": 1, "status": 1, "branch_id": 1}
    members = await db.members.find(query, projection).sort("created_at", -1).to_list(1000)

    if picker_only:
        can_view_phones = await _can_view_member_phones(current_user)
        for member in members:
            member.setdefault("status", "active")
            if not can_view_phones:
                member["phone"] = _mask_phone(member.get("phone"))
        return members

    branch_docs = await db.branches.find({}, {"_id": 0, "id": 1, "phone": 1}).to_list(500)
    branch_phone_map = {b["id"]: (b.get("phone") or "") for b in branch_docs}

    can_view_phones = await _can_view_member_phones(current_user)

    # Admin-only: flag members that have recorded subscription/profile edits
    # in the append-only audit log (entity_id may be "<mid>" or "<mid>:<aid>").
    edited_ids = set()
    if current_user.get("is_admin", False) and members:
        try:
            member_ids = [m.get("id") for m in members if m.get("id")]
            edited_ids = set(await db.audit_logs.distinct(
                "member_id",
                {
                    "member_id": {"$in": member_ids},
                    "action": {"$regex": "^(subscription\\.|member\\.update|member\\.transfer|day_extension\\.)"},
                },
            ))
        except Exception:
            import logging
            logging.getLogger("members").warning("has_edits audit enrichment failed", exc_info=True)
            edited_ids = set()

    for member in members:
        if current_user.get("is_admin", False):
            member["has_edits"] = member.get("id") in edited_ids
        member.setdefault("age", 0)
        member.setdefault("guardian_name", "")
        member.setdefault("guardian_name_ar", "")
        member.setdefault("guardian_phone", "")
        member.setdefault("email", "")
        member.setdefault("date_of_birth", "")
        member.setdefault("gender", "")
        member.setdefault("address", "")
        member.setdefault("activities", [])
        member.setdefault("status", "active")
        member["branch_phone"] = branch_phone_map.get(member.get("branch_id") or "", "")
        if not can_view_phones:
            member["phone"] = _mask_phone(member.get("phone"))
            if member.get("guardian_phone"):
                member["guardian_phone"] = _mask_phone(member.get("guardian_phone"))

    return members

def _scoped_member_query(member_id: str, current_user: dict) -> dict:
    """Build a member-id query scoped to the caller's branch for non-admins.

    Fail-closed via ``resolve_branch_filter`` — a non-admin without a
    branch_id receives 403 instead of being able to look up members from
    other branches by ID (IDOR-style cross-branch exposure).
    """
    query = {"id": member_id}
    effective_branch = resolve_branch_filter(current_user, None)
    if effective_branch:
        query["branch_id"] = effective_branch
    return query


@router.get("/lookup-by-phone")
async def lookup_members_by_phone(
    phone: str = Query(""),
    current_user: dict = Depends(get_current_user),
):
    """Find member profiles associated with a WhatsApp phone number.

    This is intentionally separate from the regular member list: admins may
    resolve a conversation from any branch in the current tenant, while
    non-admins remain pinned to their active branch and must have the
    ``member-phones`` permission.  Only the fields needed to choose a profile
    are returned; the full member document is loaded by the existing
    ``?focus=<id>`` Members page deeplink after a choice.
    """
    if not await _can_view_member_phones(current_user):
        raise HTTPException(status_code=403, detail="تتطلب هذه العملية صلاحية member-phones")

    normalized = normalize_phone(phone)
    if not normalized:
        return {"members": []}

    effective_branch = resolve_branch_filter(current_user, None)
    significant = (
        normalized[3:] if normalized.startswith("966") else
        normalized[2:] if normalized.startswith("20") else normalized
    )
    query = {
        "$or": [
            {"phone": {"$in": phone_lookup_values(phone)}},
            # Legacy imports may contain spaces, dashes, or parentheses.  The
            # final Python comparison below remains authoritative, so this
            # broad sequence only narrows the minimal projection query.
            {"phone": {"$regex": r"\D*".join(
                re.escape(digit) for digit in significant
            )}},
        ],
    }
    if effective_branch:
        query["branch_id"] = effective_branch

    projection = {
        "_id": 0,
        "id": 1,
        "name": 1,
        "name_ar": 1,
        "phone": 1,
        "branch_id": 1,
    }
    rows = await db.members.find(query, projection).limit(100).to_list(100)
    members = [
        dict(row) for row in rows
        if normalize_phone(row.get("phone")) == normalized
    ]

    branch_ids = list({row.get("branch_id") for row in members if row.get("branch_id")})
    branch_names = {}
    if branch_ids:
        branch_rows = await db.branches.find(
            {"id": {"$in": branch_ids}},
            {"_id": 0, "id": 1, "name": 1, "name_ar": 1},
        ).to_list(len(branch_ids))
        branch_names = {row["id"]: row for row in branch_rows}

    for member in members:
        branch = branch_names.get(member.get("branch_id")) or {}
        member["branch_name"] = branch.get("name") or member.get("branch_id") or ""
        member["branch_name_ar"] = (
            branch.get("name_ar")
            or branch.get("name")
            or member.get("branch_id")
            or ""
        )
        # ``phone`` is needed only for the canonical comparison above and is
        # deliberately not exposed in the lookup response.
        member.pop("phone", None)

    return {"members": members}


@router.get("/{member_id}", response_model=Member)
async def get_member(member_id: str, current_user: dict = Depends(get_current_user)):
    """Get a single member by ID (branch-scoped for non-admins)"""
    member = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    # On-demand prepaid activation: if a paid future window's start date has
    # arrived, roll the activity subdoc forward before returning the profile.
    try:
        from utils.prepaid import roll_forward_member_prepaid
        if await roll_forward_member_prepaid(db, member):
            member = await db.members.find_one(
                _scoped_member_query(member_id, current_user), {"_id": 0}
            ) or member
    except Exception:
        pass
    if not await _can_view_member_phones(current_user):
        member["phone"] = _mask_phone(member.get("phone"))
        if member.get("guardian_phone"):
            member["guardian_phone"] = _mask_phone(member.get("guardian_phone"))
    return member


@router.post("/{member_id}/notes", response_model=Member)
async def add_member_note(member_id: str, payload: MemberNoteCreate, current_user: dict = Depends(get_current_user)):
    """Append a dated note without replacing earlier notes."""
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Note cannot be empty")
    query = _scoped_member_query(member_id, current_user)
    before = await db.members.find_one(query, {"_id": 0, "notes": 1, "notes_history": 1})
    if not before:
        raise HTTPException(status_code=404, detail="Member not found")
    history = before.get("notes_history") or []
    initial = []
    if not history and (before.get("notes") or "").strip():
        initial.append({
            "id": str(uuid.uuid4()), "text": before["notes"].strip(),
            "created_at": None, "created_by": None, "archived": False,
        })
    initial.append({
        "id": str(uuid.uuid4()), "text": text,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "created_by": current_user.get("name") or current_user.get("username") or "",
        "archived": False,
    })
    result = await db.members.find_one_and_update(
        {**query, "notes": before.get("notes", ""), "notes_history": before.get("notes_history", {"$exists": False})},
        {"$push": {"notes_history": {"$each": initial}}, "$set": {"notes": text}},
        return_document=True,
    )
    if not result:
        raise HTTPException(status_code=409, detail="Notes changed; refresh and try again")
    result.pop("_id", None)
    if not await _can_view_member_phones(current_user):
        result["phone"] = _mask_phone(result.get("phone"))
        if result.get("guardian_phone"):
            result["guardian_phone"] = _mask_phone(result["guardian_phone"])
    invalidate_dashboard_caches()
    return result


@router.patch("/{member_id}/notes/{note_id}/archive", response_model=Member)
async def archive_member_note(member_id: str, note_id: str, current_user: dict = Depends(get_current_user)):
    query = _scoped_member_query(member_id, current_user)
    before = await db.members.find_one(query, {"_id": 0, "notes": 1, "notes_history": 1})
    if not before:
        raise HTTPException(status_code=404, detail="Member not found")
    history = before.get("notes_history") or []
    if not history and (before.get("notes") or "").strip():
        history = [{"id": "legacy", "text": before["notes"].strip(), "created_at": None,
                    "created_by": None, "archived": False}]
    if not any(note.get("id") == note_id and not note.get("archived") for note in history):
        raise HTTPException(status_code=404, detail="Active note not found")
    for note in history:
        if note.get("id") == note_id:
            note["archived"] = True
            note["archived_at"] = datetime.now(timezone.utc).isoformat()
    latest = next((note.get("text", "") for note in reversed(history) if not note.get("archived")), "")
    result = await db.members.find_one_and_update(
        {**query, "notes": before.get("notes", ""), "notes_history": before.get("notes_history", {"$exists": False})},
        {"$set": {"notes_history": history, "notes": latest}},
        return_document=True,
    )
    if not result:
        raise HTTPException(status_code=409, detail="Notes changed; refresh and try again")
    result.pop("_id", None)
    if not await _can_view_member_phones(current_user):
        result["phone"] = _mask_phone(result.get("phone"))
        if result.get("guardian_phone"):
            result["guardian_phone"] = _mask_phone(result["guardian_phone"])
    invalidate_dashboard_caches()
    return result

async def _create_member_core(member: MemberCreate, current_user: dict) -> Member:
    """Shared member-creation logic.

    Enforces tenant plan limits and branch isolation (non-admins are pinned to
    their own branch). The ``members-create`` PERMISSION check is intentionally
    NOT done here so callers can decide whether to require it:
      - ``POST /members`` (Members page) requires the permission.
      - ``POST /members/quick-create`` (invoice flow) does not — any
        authenticated, branch-scoped user may quick-add a member.
    """
    from utils.tenant import get_current_tenant
    tenant = get_current_tenant() or {}
    max_members = int(tenant.get("max_members") or 0)
    if max_members > 0:
        current_count = await db.members.count_documents({})
        if current_count >= max_members:
            raise HTTPException(
                status_code=402,
                detail=f"تم بلوغ الحد الأقصى للأعضاء ({max_members}) في خطة اشتراكك"
            )
    member_id = str(uuid.uuid4())
    # Branch assignment mirrors the invoice flow: an admin creating a member
    # while a branch is selected in the UI must save the member under THAT
    # branch (sent as ``branch_id`` in the payload). Non-admins stay pinned to
    # their own branch via ``require_branch_scope`` (fail-closed if missing).
    if current_user.get("is_admin", False):
        sel = getattr(member, "branch_id", None)
        branch_id = sel if (sel and sel != "all") else current_user.get("branch_id")
    else:
        branch_id = require_branch_scope(current_user)

    new_code = await generate_member_code(branch_id)

    payload = member.model_dump()
    payload.pop("branch_id", None)
    payload["preferred_language"] = "en" if str(payload.get("preferred_language") or "ar").lower().startswith("en") else "ar"
    member_doc = {
        "id": member_id,
        "member_code": new_code,
        **payload,
        "branch_id": branch_id,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    if (payload.get("notes") or "").strip():
        member_doc["notes_history"] = [{
            "id": str(uuid.uuid4()), "text": payload["notes"].strip(),
            "created_at": member_doc["created_at"],
            "created_by": current_user.get("name") or current_user.get("username") or "",
            "archived": False,
        }]
    await db.members.insert_one(member_doc)
    invalidate_dashboard_caches()
    try:
        await db.push_subscriptions.update_many(
            {"member_id": member_id, "is_active": True},
            {"$set": {"language": payload["preferred_language"]}},
        )
    except Exception:
        pass
    return Member(**{k: v for k, v in member_doc.items() if k != "_id"})


@router.post("", response_model=Member)
async def create_member(member: MemberCreate, current_user: dict = Depends(get_current_user)):
    """Create a new member (Members page) — requires the members-create permission."""
    await require_permission(current_user, "members-create")
    from utils.subscription_dates import validate_subscription_windows
    validate_subscription_windows(member.activities or [])
    return await _create_member_core(member, current_user)


@router.post("/quick-create", response_model=Member)
async def quick_create_member(member: InvoiceMemberCreate, current_user: dict = Depends(get_current_user)):
    """Quick-add a member from the invoice flow — no members-create permission required.

    Still requires authentication and enforces branch isolation + plan limits.
    Nationality and preferred language are mandatory for this (invoice) entry point.
    """
    if not (member.nationality or "").strip():
        raise HTTPException(status_code=422, detail="الجنسية مطلوبة")
    from utils.subscription_dates import validate_subscription_windows
    validate_subscription_windows(member.activities or [])
    return await _create_member_core(member, current_user)

@router.put("/{member_id}", response_model=Member)
async def update_member(member_id: str, member: MemberUpdate, current_user: dict = Depends(get_current_user)):
    """Update an existing member"""
    from utils.subscription_dates import validate_subscription_windows
    validate_subscription_windows(member.activities or [])
    update_data = {k: v for k, v in member.model_dump().items() if v is not None}
    # Phone privacy: callers without the 'member-phones' permission only ever
    # see masked numbers, so never let a masked value overwrite the real one.
    can_view_phones = await _can_view_member_phones(current_user)
    if not can_view_phones:
        update_data.pop("phone", None)
        update_data.pop("guardian_phone", None)
    for _pf in ("phone", "guardian_phone"):
        _pv = update_data.get(_pf)
        if isinstance(_pv, str) and PHONE_MASK_CHAR in _pv:
            update_data.pop(_pf, None)
    if "preferred_language" in update_data:
        update_data["preferred_language"] = "en" if str(update_data["preferred_language"]).lower().startswith("en") else "ar"
    if not update_data:
        raise HTTPException(status_code=400, detail="No data to update")

    before = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0})
    if before and "activities" in update_data:
        from utils.schedule_changes import protect_schedule_edit
        for after in update_data["activities"]:
            for old in before.get("activities") or []:
                if old.get("activity_id") == after.get("activity_id"):
                    protect_schedule_edit(old, after)
                    if old.get("source_id") == after.get("source_id") and old.get("start_date") == after.get("start_date"):
                        for key in ("source_period_key", "schedule_reconciliation"):
                            if key in old:
                                after[key] = old[key]
    update_query = _scoped_member_query(member_id, current_user)
    if before and "activities" in update_data:
        update_query["activities"] = before.get("activities") or []
    update_ops = {"$set": update_data}
    if before and "notes" in update_data and update_data["notes"] != (before.get("notes") or ""):
        update_query["notes"] = before.get("notes", {"$exists": False})
        update_query["notes_history"] = before.get("notes_history", {"$exists": False})
        entries = []
        if not before.get("notes_history") and (before.get("notes") or "").strip():
            entries.append({"id": str(uuid.uuid4()), "text": before["notes"].strip(),
                            "created_at": None, "created_by": None, "archived": False})
        if (update_data["notes"] or "").strip():
            entries.append({"id": str(uuid.uuid4()), "text": update_data["notes"].strip(),
                            "created_at": datetime.now(timezone.utc).isoformat(),
                            "created_by": current_user.get("name") or current_user.get("username") or "",
                            "archived": False})
        if entries:
            update_ops["$push"] = {"notes_history": {"$each": entries}}
    result = await db.members.find_one_and_update(
        update_query,
        update_ops,
        return_document=True
    )
    if not result:
        raise HTTPException(status_code=404, detail="Member not found")
    invalidate_dashboard_caches()
    if "preferred_language" in update_data:
        try:
            await db.push_subscriptions.update_many(
                {"member_id": member_id, "is_active": True},
                {"$set": {"language": update_data["preferred_language"]}},
            )
        except Exception:
            pass
    from utils.audit import log_audit
    await log_audit(
        actor=current_user,
        action="member.update",
        entity_type="member",
        entity_id=member_id,
        entity_name=(result.get("name_ar") or result.get("name") or ""),
        before=before,
        after=result,
    )
    if not can_view_phones:
        result["phone"] = _mask_phone(result.get("phone"))
        if result.get("guardian_phone"):
            result["guardian_phone"] = _mask_phone(result.get("guardian_phone"))
    return Member(**{k: v for k, v in result.items() if k != "_id"})

async def _transfer_member_doc(member: dict, new_branch: str, transfer_date: str, current_user: dict):
    """Move a single member to a new branch. Levels/coaches are branch-bound, so
    their links are cleared (training days/times kept) to let the member be
    re-assigned at the new branch. Subscription/sessions/activity dates are kept."""
    member_id = member["id"]
    old_branch = member.get("branch_id")
    activities = member.get("activities") or []
    old_level_ids = [a.get("level_id") for a in activities if a.get("level_id")]
    new_activities = []
    for a in activities:
        a = dict(a)
        a["level_id"] = ""
        a["coach_id"] = ""
        new_activities.append(a)
    transfer_entry = {
        "from_branch_id": old_branch,
        "to_branch_id": new_branch,
        "transfer_date": transfer_date,
        "by": current_user.get("username") or current_user.get("id"),
        "at": datetime.now(timezone.utc).isoformat(),
    }
    await db.members.update_one(
        {"id": member_id},
        {"$set": {"branch_id": new_branch, "activities": new_activities},
         "$push": {"transfers": transfer_entry}}
    )
    invalidate_dashboard_caches()
    # Drop the member from the old (branch-bound) level membership caches.
    valid_level_ids = [lid for lid in old_level_ids if lid]
    if valid_level_ids:
        await db.levels.update_many(
            {"id": {"$in": valid_level_ids}},
            {"$pull": {"members": member_id}}
        )
    return old_branch


@router.post("/transfer-bulk")
async def transfer_members_bulk(req: MemberBulkTransferRequest, current_user: dict = Depends(get_current_user)):
    """Transfer multiple members to another branch at once."""
    new_branch = (req.new_branch_id or "").strip()
    if not new_branch or new_branch == "all":
        raise HTTPException(status_code=400, detail="يجب اختيار الفرع الجديد")
    if not req.member_ids:
        raise HTTPException(status_code=400, detail="يجب اختيار عضو واحد على الأقل")
    # Cross-branch transfers are admin-only: non-admins are pinned to their own
    # branch, so moving members to a different branch would break isolation.
    if not current_user.get("is_admin", False) and new_branch != current_user.get("branch_id"):
        raise HTTPException(status_code=403, detail="غير مصرح بنقل الأعضاء لفرع آخر")
    branch_exists = await db.branches.find_one({"id": new_branch}, {"_id": 1})
    if not branch_exists:
        raise HTTPException(status_code=400, detail="الفرع الجديد غير موجود")
    transfer_date = (req.transfer_date or "").strip() or datetime.now(timezone.utc).strftime("%Y-%m-%d")

    # Scope: non-admins can only act on members within their own branch.
    base_query = {"id": {"$in": req.member_ids}}
    effective_branch = resolve_branch_filter(current_user, None)
    if effective_branch:
        base_query["branch_id"] = effective_branch
    members = await db.members.find(base_query, {"_id": 0}).to_list(len(req.member_ids) + 10)

    moved, skipped = 0, 0
    for m in members:
        if m.get("branch_id") == new_branch:
            skipped += 1
            continue
        await _transfer_member_doc(m, new_branch, transfer_date, current_user)
        moved += 1

    cache_invalidate("levels:")
    from utils.audit import log_audit
    try:
        await log_audit(
            actor=current_user,
            action="member.transfer_bulk",
            entity_type="member",
            entity_id="",
            entity_name=f"{moved} → {new_branch}",
            after={"new_branch_id": new_branch, "moved": moved, "skipped": skipped, "transfer_date": transfer_date},
        )
    except Exception:
        pass
    return {"message": "تم نقل الأعضاء للفرع الجديد", "moved": moved, "skipped": skipped,
            "new_branch_id": new_branch, "transfer_date": transfer_date}


@router.post("/{member_id}/transfer")
async def transfer_member(member_id: str, req: MemberTransferRequest, current_user: dict = Depends(get_current_user)):
    """Transfer a single member to another branch."""
    new_branch = (req.new_branch_id or "").strip()
    if not new_branch or new_branch == "all":
        raise HTTPException(status_code=400, detail="يجب اختيار الفرع الجديد")
    member = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member.get("branch_id") == new_branch:
        raise HTTPException(status_code=400, detail="العضو موجود بالفعل في هذا الفرع")
    # Cross-branch transfers are admin-only (see bulk endpoint for rationale).
    if not current_user.get("is_admin", False) and new_branch != current_user.get("branch_id"):
        raise HTTPException(status_code=403, detail="غير مصرح بنقل الأعضاء لفرع آخر")
    branch_exists = await db.branches.find_one({"id": new_branch}, {"_id": 1})
    if not branch_exists:
        raise HTTPException(status_code=400, detail="الفرع الجديد غير موجود")
    transfer_date = (req.transfer_date or "").strip() or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    await _transfer_member_doc(member, new_branch, transfer_date, current_user)
    cache_invalidate("levels:")
    from utils.audit import log_audit
    try:
        old_branch_id = member.get("branch_id") or ""
        branch_docs = await db.branches.find(
            {"id": {"$in": [b for b in (old_branch_id, new_branch) if b]}},
            {"_id": 0, "id": 1, "name": 1, "name_ar": 1},
        ).to_list(2)
        bname = {b["id"]: (b.get("name_ar") or b.get("name") or b["id"]) for b in branch_docs}
        await log_audit(
            actor=current_user,
            action="member.transfer",
            entity_type="member",
            entity_id=member_id,
            entity_name=(member.get("name_ar") or member.get("name") or ""),
            before={"branch_id": old_branch_id, "branch_name": bname.get(old_branch_id, old_branch_id)},
            after={"branch_id": new_branch, "branch_name": bname.get(new_branch, new_branch), "transfer_date": transfer_date},
        )
    except Exception:
        pass
    return {"message": "تم نقل العضو للفرع الجديد", "new_branch_id": new_branch, "transfer_date": transfer_date}


@router.patch("/{member_id}/marked")
async def set_member_marked(member_id: str, payload: dict, current_user: dict = Depends(get_current_user)):
    """Set the manual `marked` flag for a member (used as a free-form admin tag)."""
    marked = bool(payload.get("marked", False))
    result = await db.members.find_one_and_update(
        _scoped_member_query(member_id, current_user),
        {"$set": {"marked": marked}},
        return_document=True
    )
    if not result:
        raise HTTPException(status_code=404, detail="Member not found")
    return {"id": member_id, "marked": marked}

@router.post("/request-print")
async def request_members_print(payload: dict, current_user: dict = Depends(get_current_user)):
    if not current_user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")
    member_ids = payload.get("member_ids") or []
    if not isinstance(member_ids, list) or not member_ids:
        raise HTTPException(status_code=400, detail="member_ids list required")
    now_iso = datetime.now(timezone.utc).isoformat()
    query = {"id": {"$in": member_ids}}
    effective_branch = resolve_branch_filter(current_user, None)
    if effective_branch:
        query["branch_id"] = effective_branch
    result = await db.members.update_many(
        query,
        {"$set": {"card_print_requested_at": now_iso,
                  "card_print_requested_by": current_user.get("username") or current_user.get("id") or ""},
         "$inc": {"card_print_count": 1}},
    )
    return {"updated": result.modified_count, "requested_at": now_iso}


@router.post("/mark-printed")
async def mark_members_printed(payload: dict, current_user: dict = Depends(get_current_user)):
    if not current_user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")
    member_ids = payload.get("member_ids") or []
    if not isinstance(member_ids, list) or not member_ids:
        raise HTTPException(status_code=400, detail="member_ids list required")
    now_iso = datetime.now(timezone.utc).isoformat()
    query = {"id": {"$in": member_ids}}
    effective_branch = resolve_branch_filter(current_user, None)
    if effective_branch:
        query["branch_id"] = effective_branch
    result = await db.members.update_many(
        query,
        {"$set": {"card_printed_at": now_iso, "card_printed_by": current_user.get("username") or current_user.get("id") or ""}}
    )
    return {"updated": result.modified_count, "printed_at": now_iso}

@router.delete("/{member_id}")
async def delete_member(member_id: str, current_user: dict = Depends(get_current_user)):
    """Delete a member"""
    before = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0})
    result = await db.members.delete_one(_scoped_member_query(member_id, current_user))
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Member not found")
    # Photos live in the member_photos store — clean up the orphan doc.
    try:
        from utils.member_photos import delete_member_photo
        await delete_member_photo(db, member_id)
    except Exception:
        pass
    invalidate_dashboard_caches()
    from utils.audit import log_audit
    await log_audit(
        actor=current_user,
        action="member.delete",
        entity_type="member",
        entity_id=member_id,
        entity_name=(before or {}).get("name_ar") or (before or {}).get("name", ""),
        before=before,
    )
    return {"message": "Member deleted"}

@router.post("/{member_id}/activities/delete")
async def delete_member_activity(member_id: str, payload: dict, current_user: dict = Depends(get_current_user)):
    """Permanently remove one activity subdoc from a member (admin only).

    Matches the exact subdoc by activity_id + start_date + end_date so
    multiple renewal periods of the same activity are not all removed.
    """
    if not current_user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")
    activity_id = payload.get("activity_id") or ""
    start_date = payload.get("start_date") or ""
    end_date = payload.get("end_date") or ""
    if not activity_id:
        raise HTTPException(status_code=400, detail="activity_id required")

    member = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    activities = member.get("activities") or []
    target = next(
        (a for a in activities
         if a.get("activity_id") == activity_id
         and (a.get("start_date") or "") == start_date
         and (a.get("end_date") or "") == end_date),
        None,
    )
    if target is None:
        raise HTTPException(status_code=404, detail="Activity not found on member")

    pull_match = {"activity_id": activity_id}
    for field, value in (("start_date", start_date), ("end_date", end_date)):
        if value:
            pull_match[field] = value
        else:
            pull_match[field] = {"$in": [None, ""]}
    result = await db.members.update_one(
        _scoped_member_query(member_id, current_user),
        {"$pull": {"activities": pull_match}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Activity not found on member")
    invalidate_dashboard_caches()

    # Level cache cleanup: drop the member from the level's members[] only if
    # no remaining activity still links that level.
    level_id = target.get("level_id")
    if level_id:
        after = await db.members.find_one({"id": member_id}, {"_id": 0, "activities": 1}) or {}
        remaining = after.get("activities") or []
        if not any((a.get("level_id") or "") == level_id for a in remaining):
            await db.levels.update_one({"id": level_id}, {"$pull": {"members": member_id}})
            await db.level_subscriptions.delete_many({"member_id": member_id, "level_id": level_id})

    from utils.audit import log_audit
    await log_audit(
        actor=current_user,
        action="subscription.delete",
        entity_type="member",
        entity_id=member_id,
        entity_name=target.get("activity_name") or "",
        before=target,
    )
    return {"message": "Activity deleted"}

@router.post("/{member_id}/activities")
async def add_member_activity(member_id: str, activity: MemberActivity, current_user: dict = Depends(get_current_user)):
    """Add an activity to a member.

    Requires the ``members-add-activity`` permission, but users holding the
    ``renewals`` permission are also allowed because the renewal flow adds a
    new activity period through this same endpoint.
    """
    if not current_user.get("is_admin", False):
        user_doc = await db.users.find_one({"id": current_user.get("user_id")}, {"_id": 0, "permissions": 1})
        perms = (user_doc or {}).get("permissions") or []
        if not ("members-add-activity" in perms or "renewals" in perms):
            raise HTTPException(status_code=403, detail="تتطلب هذه العملية صلاحية 'إضافة نشاط لعضو' أو 'التجديدات'")
    from utils.subscription_dates import validate_subscription_windows
    validate_subscription_windows([activity])
    duplicate_period = {
        "activity_id": activity.activity_id,
        "start_date": activity.start_date,
        "end_date": activity.end_date,
    }
    result = await db.members.update_one(
        {**_scoped_member_query(member_id, current_user),
         "activities": {"$not": {"$elemMatch": duplicate_period}}},
        {"$push": {"activities": activity.model_dump()}}
    )
    if result.matched_count == 0:
        member = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 1})
        if not member:
            raise HTTPException(status_code=404, detail="Member not found")
        raise HTTPException(status_code=409, detail="هذا النشاط موجود بالفعل لنفس فترة الاشتراك")
    invalidate_dashboard_caches()
    from utils.audit import log_audit
    await log_audit(
        actor=current_user,
        action="subscription.add",
        entity_type="member",
        entity_id=member_id,
        entity_name=activity.activity_name or "",
        after=activity.model_dump(),
    )
    return {"message": "Activity added"}

@router.get("/{member_id}/subscription-audit")
async def get_member_subscription_audit(member_id: str, current_user: dict = Depends(get_current_user)):
    """Read-only edit history of a member's subscriptions (audit trail).

    Entries come from the append-only audit log — there is no delete
    endpoint, so the history cannot be erased from the UI. Admin-only.
    """
    if not current_user.get("is_admin", False):
        raise HTTPException(status_code=403, detail="هذا السجل متاح للأدمن فقط")
    member = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0, "id": 1})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    logs = await db.audit_logs.find(
        {
            # normalized indexed linkage (see utils/audit.py + backfill)
            "member_id": member_id,
            "action": {"$regex": "^(subscription\\.|member\\.update|member\\.transfer|day_extension\\.)"},
        },
        {"_id": 0},
    ).sort("created_at", -1).limit(200).to_list(200)
    return logs


_PROFILE_CHANGE_FIELD_MAP = {
    "name": "name_ar",
    "phone": "phone",
    "date_of_birth": "date_of_birth",
}

_PROFILE_CHANGE_FIELD_LABELS = {
    "name": ("الاسم", "Name"),
    "phone": ("رقم الجوال", "Phone"),
    "date_of_birth": ("تاريخ الميلاد", "Date of birth"),
}


@router.post("/{member_id}/apply-change-request/{message_id}")
async def apply_profile_change_request(
    member_id: str,
    message_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Apply a member's pending profile change request and mark the source
    message resolved.

    The request is created by `POST /member-portal/profile/change-request`
    and stored as a regular admin-inbox message tagged with
    ``kind="profile_change_request"`` plus a structured ``change_request``
    payload (field, current_value, new_value, reason). This endpoint lets an
    admin apply the requested value to the member record in one click and
    records that the request has been resolved so it stops appearing as
    pending in the inbox and on the member's profile page.
    """
    # Same gate as the inbox UI that hosts this action: staff need the
    # 'messages' permission (admins bypass). Without this, any authenticated
    # user could mutate member PII via a raw API call.
    await require_permission(current_user, "messages")
    msg = await db.messages.find_one(
        {"id": message_id, "kind": "profile_change_request"},
        {"_id": 0},
    )
    if not msg:
        raise HTTPException(status_code=404, detail="طلب التعديل غير موجود")
    # Validate the message belongs to the targeted member (defends against
    # sending an arbitrary message_id that points at a different member).
    if msg.get("recipient_member_id") != member_id and msg.get("sender_id") != member_id:
        raise HTTPException(status_code=400, detail="طلب التعديل لا يخص هذا العضو")
    existing_status = msg.get("change_request_status")
    if existing_status == "applied":
        raise HTTPException(status_code=400, detail="تم تطبيق هذا الطلب من قبل")
    if existing_status == "rejected":
        raise HTTPException(status_code=400, detail="تم رفض هذا الطلب من قبل")

    cr = msg.get("change_request") or {}
    field = cr.get("field")
    new_value = (cr.get("new_value") or "").strip()
    if field not in _PROFILE_CHANGE_FIELD_MAP or not new_value:
        raise HTTPException(status_code=400, detail="بيانات الطلب غير صالحة")

    target_field = _PROFILE_CHANGE_FIELD_MAP[field]
    member_result = await db.members.find_one_and_update(
        _scoped_member_query(member_id, current_user),
        {"$set": {target_field: new_value}},
        return_document=True,
    )
    if not member_result:
        raise HTTPException(status_code=404, detail="Member not found")

    now = datetime.now(timezone.utc).isoformat()
    applied_by = current_user.get("user_id", current_user.get("sub", ""))
    await db.messages.update_one(
        {"id": message_id},
        {"$set": {
            "change_request_status": "applied",
            "change_request_applied_at": now,
            "change_request_applied_by": applied_by,
            "read_by_admin": True,
        }},
    )

    # Notify the member: append an admin->member confirmation in the same
    # thread so the change is visible in the messages tab, and fire a push
    # notification on their registered devices. Failures here must not roll
    # back the actual profile update.
    label_ar, label_en = _PROFILE_CHANGE_FIELD_LABELS[field]
    subject_ar = f"تم تحديث {label_ar}"
    subject_en = f"Your {label_en.lower()} has been updated"
    body_ar = f"تم تحديث {label_ar} إلى {new_value}."
    body_en = f"Your {label_en.lower()} has been updated to {new_value}."
    confirm_subject = f"{subject_ar} / {subject_en}"
    confirm_body = f"{body_ar}\n{body_en}"

    confirm_id = str(uuid.uuid4())
    await db.messages.insert_one({
        "id": confirm_id,
        "thread_id": member_id,
        "sender_type": "admin",
        "sender_id": applied_by,
        "sender_name": current_user.get(
            "name", current_user.get("username", "الإدارة")
        ),
        "recipient_member_id": member_id,
        "recipient_name": member_result.get("name_ar")
        or member_result.get("name")
        or "",
        "subject": confirm_subject,
        "body": confirm_body,
        "is_broadcast": False,
        "read_by_member": False,
        "read_by_admin": True,
        "created_at": now,
    })

    try:
        from .messages import send_message_push
        await send_message_push(member_id, confirm_subject, confirm_body)
    except Exception as e:
        print(f"apply_profile_change_request push error: {e}")

    return {
        "success": True,
        "message_id": message_id,
        "field": field,
        "target_field": target_field,
        "new_value": new_value,
        "applied_at": now,
        "confirmation_message_id": confirm_id,
        "member": Member(**{k: v for k, v in member_result.items() if k != "_id"}),
    }


@router.post("/{member_id}/reject-change-request/{message_id}")
async def reject_profile_change_request(
    member_id: str,
    message_id: str,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    current_user: dict = Depends(get_current_user),
):
    """Mark a member's pending profile change request as rejected without
    touching the member record.

    Mirrors :func:`apply_profile_change_request` but records
    ``change_request_status = "rejected"`` instead. The optional ``reason``
    in the body, if provided, is sent back to the member as a regular admin
    reply so they understand why the request was dismissed. The original
    request message is also marked ``read_by_admin=True`` so it disappears
    from the pending count and from the member's "request pending" indicator.
    """
    await require_permission(current_user, "messages")
    msg = await db.messages.find_one(
        {"id": message_id, "kind": "profile_change_request"},
        {"_id": 0},
    )
    if not msg:
        raise HTTPException(status_code=404, detail="طلب التعديل غير موجود")
    if msg.get("recipient_member_id") != member_id and msg.get("sender_id") != member_id:
        raise HTTPException(status_code=400, detail="طلب التعديل لا يخص هذا العضو")
    status = msg.get("change_request_status")
    if status == "applied":
        raise HTTPException(status_code=400, detail="تم تطبيق هذا الطلب من قبل")
    if status == "rejected":
        raise HTTPException(status_code=400, detail="تم رفض هذا الطلب من قبل")

    # Confirm the member exists & is in scope before touching anything else.
    member_doc = await db.members.find_one(
        _scoped_member_query(member_id, current_user),
        {"_id": 0, "id": 1, "name_ar": 1, "name": 1},
    )
    if not member_doc:
        raise HTTPException(status_code=404, detail="Member not found")

    raw_reason = ""
    if isinstance(payload, dict):
        raw_reason = (payload.get("reason") or "").strip()
    if len(raw_reason) > 500:
        raise HTTPException(status_code=400, detail="السبب طويل جداً")

    now = datetime.now(timezone.utc).isoformat()
    rejected_by = current_user.get("user_id", current_user.get("sub", ""))
    update_fields: Dict[str, Any] = {
        "change_request_status": "rejected",
        "change_request_rejected_at": now,
        "change_request_rejected_by": rejected_by,
        "read_by_admin": True,
    }
    if raw_reason:
        update_fields["change_request_rejection_reason"] = raw_reason

    await db.messages.update_one(
        {"id": message_id},
        {"$set": update_fields},
    )

    reply_id: Optional[str] = None
    if raw_reason:
        cr = msg.get("change_request") or {}
        field_label = cr.get("field_label_ar") or cr.get("field") or ""
        subject = (
            f"رفض طلب تعديل {field_label}".strip()
            if field_label
            else "رفض طلب التعديل"
        )
        body_lines = ["تم رفض طلب التعديل."]
        if field_label:
            body_lines[0] = f"تم رفض طلب تعديل {field_label}."
        body_lines.append(f"السبب: {raw_reason}")

        reply_id = str(uuid.uuid4())
        await db.messages.insert_one({
            "id": reply_id,
            "thread_id": member_id,
            "sender_type": "admin",
            "sender_id": rejected_by,
            "sender_name": current_user.get(
                "name", current_user.get("username", "الإدارة")
            ),
            "recipient_member_id": member_id,
            "recipient_name": member_doc.get("name_ar") or member_doc.get("name") or "",
            "subject": subject,
            "body": "\n".join(body_lines),
            "is_broadcast": False,
            "read_by_member": False,
            "read_by_admin": True,
            "created_at": now,
        })

    return {
        "success": True,
        "message_id": message_id,
        "rejected_at": now,
        "rejected_by": rejected_by,
        "reason": raw_reason,
        "reply_id": reply_id,
    }


class ScheduleChangeRequest(BaseModel):
    activity: MemberActivity
    mode: Literal["future_only", "retrospective_correction"]
    reason: str = ""
    preview_token: Optional[str] = None


async def _authorize_schedule_change(current_user: dict, member_id: str, activity_id: str, activity: MemberActivity):
    granted = await require_any_permission(current_user, ("members-edit", "members-schedule-edit"))
    if granted == "members-edit":
        return
    member = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0, "activities": 1})
    old = next((a for a in (member or {}).get("activities", []) if a.get("activity_id") == activity_id), None)
    if old is None:
        raise HTTPException(status_code=404, detail="Member activity not found")
    schedule_fields = {"schedule", "training_days", "training_time", "day_times"}
    old_data = {**old, "activity_name": old.get("activity_name") or activity.activity_name}
    before = MemberActivity.model_validate(old_data).model_dump(exclude=schedule_fields)
    after = activity.model_dump(exclude=schedule_fields)
    if before != after:
        raise HTTPException(status_code=403, detail="صلاحية تعديل المواعيد لا تسمح بتغيير بيانات الاشتراك الأخرى")


@router.post("/{member_id}/activities/{activity_id}/schedule-change/preview")
async def preview_schedule_change(member_id: str, activity_id: str, data: ScheduleChangeRequest,
                                  current_user: dict = Depends(get_current_user)):
    await _authorize_schedule_change(current_user, member_id, activity_id, data.activity)
    from utils.schedule_changes import build_plan
    from utils.subscription_dates import validate_subscription_windows
    validate_subscription_windows([data.activity])
    member = await db.members.find_one(_scoped_member_query(member_id, current_user), {"_id": 0})
    if not member:
        raise HTTPException(404, detail="Member not found")
    return (await build_plan(db, member, activity_id, data.model_dump()))["public"]


@router.post("/{member_id}/activities/{activity_id}/schedule-change/confirm")
async def confirm_schedule_change(member_id: str, activity_id: str, data: ScheduleChangeRequest,
                                  current_user: dict = Depends(get_current_user),
                                  notify_whatsapp: bool = Query(True)):
    await _authorize_schedule_change(current_user, member_id, activity_id, data.activity)
    from utils.schedule_changes import commit_plan
    from utils.subscription_dates import validate_subscription_windows
    validate_subscription_windows([data.activity])
    member, plan = await commit_plan(db, _scoped_member_query(member_id, current_user),
                                     activity_id, data.model_dump(), current_user)
    invalidate_dashboard_caches()
    cache_invalidate("levels:")
    try:
        await _notify_schedule_change(
            member_id=member_id, member_doc=member, before_act=plan["before"],
            after_act=plan["after"], notify_whatsapp=notify_whatsapp is not False,
        )
    except Exception:
        logger.exception("Schedule change notification failed after committed change")
    return {"message": "Activity updated", **plan["public"]}


@router.put("/{member_id}/activities/{activity_id}")
async def update_member_activity(member_id: str, activity_id: str, activity: MemberActivity, current_user: dict = Depends(get_current_user), notify_whatsapp: bool = Query(True)):
    """Update a member's activity"""
    from utils.subscription_dates import validate_subscription_windows
    validate_subscription_windows([activity])
    scoped = _scoped_member_query(member_id, current_user)
    scoped["activities.activity_id"] = activity_id
    before_member = await db.members.find_one(
        scoped,
        {"_id": 0, "id": 1, "activities": 1, "name_ar": 1, "name": 1, "phone": 1, "branch_id": 1},
    )
    before_act = None
    if before_member:
        for a in (before_member.get("activities") or []):
            if a.get("activity_id") == activity_id:
                before_act = a
                break
    from utils.schedule_changes import protect_schedule_edit
    after_activity = activity.model_dump()
    protect_schedule_edit(before_act, after_activity)
    if before_act and before_act.get("source_id") == after_activity.get("source_id") and before_act.get("start_date") == after_activity.get("start_date"):
        for key in ("source_period_key", "schedule_reconciliation", "session_transfer_delta", "session_transfer_dates"):
            if key in before_act:
                after_activity[key] = before_act[key]
    if before_member:
        scoped["activities"] = before_member.get("activities") or []
    result = await db.members.update_one(
        scoped,
        {"$set": {"activities.$": after_activity}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Member or activity not found")
    invalidate_dashboard_caches()
    try:
        from utils.audit import log_audit
        await log_audit(
            actor=current_user,
            action="subscription.update",
            entity_type="member_activity",
            entity_id=f"{member_id}:{activity_id}",
            entity_name=(before_member or {}).get("name_ar") or (before_member or {}).get("name", ""),
            before=before_act,
            after=activity.model_dump(),
        )
    except Exception:
        pass

    # Notify the member when their training schedule (الموعد) changed.
    try:
        await _notify_schedule_change(
            member_id=member_id,
            member_doc=before_member,
            before_act=before_act,
            after_act=activity.model_dump(),
            notify_whatsapp=notify_whatsapp is not False,
        )
    except Exception:
        pass

    return {"message": "Activity updated"}


def _activity_schedule_str(act: dict) -> str:
    """Human-readable schedule string for an activity entry.
    Prefers the free-text ``schedule`` field, else builds it from
    ``training_days`` + ``training_time``."""
    if not act:
        return ""
    day_times = act.get("day_times") or {}
    if day_times:
        values = [
            f"{day}: {time}"
            for day, time in day_times.items()
            if str(day or "").strip() and str(time or "").strip()
        ]
        if values:
            return "، ".join(values)
    s = (act.get("schedule") or "").strip()
    if s:
        return s
    days = act.get("training_days") or []
    time = (act.get("training_time") or "").strip()
    days_str = " و ".join([d for d in days if d]) if days else ""
    if days_str and time:
        return f"{days_str} - {time}"
    return days_str or time


async def _notify_schedule_change(member_id: str, member_doc: Optional[dict],
                                  before_act: Optional[dict], after_act: dict,
                                  notify_whatsapp: bool = True) -> None:
    """Insert an in-app notification + send a push when a member's training
    schedule fields (schedule / training_days / training_time) changed.
    A level transfer can also change the hour; never send WhatsApp for that
    transfer, even if an older caller did not pass notify_whatsapp=False."""
    def _sig(a: Optional[dict]):
        a = a or {}
        days = a.get("training_days") or []
        day_times = a.get("day_times") or {}
        return (
            (a.get("schedule") or "").strip(),
            tuple(d for d in days if d),
            (a.get("training_time") or "").strip(),
            tuple(sorted((k, (v or "").strip()) for k, v in day_times.items())),
        )

    if _sig(before_act) == _sig(after_act):
        return

    new_sched = _activity_schedule_str(after_act)
    activity_name = after_act.get("activity_name") or (before_act or {}).get("activity_name") or "التدريب"
    now = datetime.now(timezone.utc).isoformat()

    if new_sched:
        message_ar = f"تم تغيير موعد تدريبك ({activity_name}) إلى: {new_sched}"
        message_en = f"Your training schedule for ({activity_name}) has been changed to: {new_sched}"
    else:
        message_ar = f"تم تحديث موعد تدريبك ({activity_name}). يرجى مراجعة جدولك."
        message_en = f"Your training schedule for ({activity_name}) has been updated. Please review your schedule."

    notif = {
        "id": str(uuid.uuid4()),
        "member_id": member_id,
        "type": "schedule_changed",
        "title_ar": "تم تغيير موعد التدريب",
        "title_en": "Training schedule changed",
        "message_ar": message_ar,
        "message_en": message_en,
        "new_schedule": new_sched,
        "old_schedule": _activity_schedule_str(before_act),
        "link": "/member-schedule",
        "activity_name": activity_name,
        "is_read": False,
        "created_at": now,
    }
    await db.member_notifications.insert_one(notif)

    try:
        from routes.whatsapp import send_schedule_update_whatsapp_notice
        old_sched = _activity_schedule_str(before_act) or "غير محدد"
        member_name = (member_doc or {}).get("name_ar") or (member_doc or {}).get("name") or ""
        whatsapp_message = (
            f"تم تغيير موعد تدريب {member_name} 🔄\n"
            f"النشاط: {activity_name}\n"
            f"الموعد السابق: {old_sched}\n"
            f"الموعد الجديد: {new_sched or 'يرجى التواصل مع الفرع'}"
            f"\n\n— English —\n"
            f"Training schedule changed for {member_name}.\n"
            f"Activity: {activity_name}\n"
            f"Previous schedule: {_activity_schedule_str(before_act) or 'Not specified'}\n"
            f"New schedule: {new_sched or 'Please contact the branch'}"
        )
        if notify_whatsapp and (
            (before_act or {}).get("level_id") or ""
        ) == (after_act.get("level_id") or ""):
            await send_schedule_update_whatsapp_notice(
                member_doc or {"id": member_id},
                whatsapp_message,
                notice_type="schedule_changed_cloud",
            )
    except Exception:
        pass

    try:
        from routes.push_notifications import send_push_to_members, NotificationPayload
        payload = NotificationPayload(
            title="تم تغيير موعد التدريب",
            body=message_ar,
            title_en="Training schedule changed",
            body_en=message_en,
            url="/member-schedule",
            tag="schedule-changed",
            data={"type": "schedule_changed"},
        )
        await send_push_to_members(payload, [member_id])
    except Exception:
        pass
