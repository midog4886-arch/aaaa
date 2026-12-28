"""
Public Self-Registration Requests
==================================
Lets a parent/guardian self-register through a public per-branch link
(no authentication). Submissions land in a review queue (status="pending")
as `registration_requests` documents and are NEVER auto-converted into
members — a supervisor reviews each one and completes it into an invoice
through the normal invoice flow.

Routes:
  Public (no auth, tenant resolved from X-Tenant-Slug / subdomain):
    GET  /public/registration/{branch_id}   -> branch name + its activities
    POST /public/registration/{branch_id}   -> create a pending request
  Admin/staff (auth + branch scope):
    GET    /registration-requests            -> list (branch-scoped)
    PUT    /registration-requests/{req_id}   -> update status
    DELETE /registration-requests/{req_id}   -> delete / reject
"""
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime, timezone, timedelta
import logging
import re
import uuid
import hashlib
import unicodedata
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from database import db
from utils.auth import get_current_user, require_branch_scope, resolve_branch_filter
from utils.tenant import get_current_tenant
from utils.phone import normalize_phone

router = APIRouter(tags=["RegistrationRequests"])
logger = logging.getLogger(__name__)

STAFF_CONTACT_FOLLOWUP_REASONS = {"contacted", "staff_contacted"}
# A registration request is considered converted when it has a real invoice
# document.  Payment is intentionally not part of this invariant: a pending
# invoice is still an invoice.  A cancelled/failed invoice, however, is not a
# successful conversion and must not hide the request from the pending queue.
INVALID_REGISTRATION_INVOICE_STATUSES = {
    "cancelled", "canceled", "failed", "error", "void",
}


def _safe_location_url(url) -> str:
    """Only expose http(s) links to the public page — the value is rendered
    as an <a href>, so any other scheme (javascript:, data:, ...) is dropped
    even if bad legacy data exists in the DB."""
    url = (url or "").strip()
    return url if url.lower().startswith(("http://", "https://")) else ""


def _mask_phone(phone):
    """Keep the same phone privacy boundary used by the members API."""
    if not phone:
        return phone
    value = str(phone).strip()
    if len(value) <= 5:
        return value
    return value[:3] + "•" * (len(value) - 5) + value[-2:]


async def _can_view_registration_request_phones(current_user: dict) -> bool:
    """Admins and users with the existing member-phones permission may see
    registration-request numbers.  Do not trust permissions from a stale
    client token; load them from the tenant user document when needed."""
    if current_user.get("is_admin", False):
        return True
    if "member-phones" in (current_user.get("permissions") or []):
        return True
    user_id = current_user.get("user_id") or current_user.get("id")
    if not user_id:
        return False
    user_doc = await db.users.find_one(
        {"id": user_id}, {"_id": 0, "permissions": 1}
    )
    return "member-phones" in ((user_doc or {}).get("permissions") or [])


async def _can_open_members(current_user: dict) -> bool:
    """Keep member identity links behind the Members page permission."""
    if current_user.get("is_admin", False):
        return True
    user_id = current_user.get("user_id") or current_user.get("id")
    if not user_id:
        return False
    user_doc = await db.users.find_one(
        {"id": user_id}, {"_id": 0, "permissions": 1}
    )
    return "members" in ((user_doc or {}).get("permissions") or [])


def _timestamp_value(value):
    """Return a JSON-safe timestamp without inventing one for old data."""
    if isinstance(value, datetime):
        return value.replace(tzinfo=value.tzinfo or timezone.utc).isoformat()
    return value


def _latest_timestamp(*values):
    """Choose the latest known timestamp while retaining malformed legacy
    values rather than fabricating a fallback date."""
    known = [value for value in values if value not in (None, "")]
    if not known:
        return None
    parsed = []
    for value in known:
        timestamp = _timestamp_value(value)
        try:
            parsed_time = datetime.fromisoformat(str(timestamp).replace("Z", "+00:00"))
            if parsed_time.tzinfo is None:
                parsed_time = parsed_time.replace(tzinfo=timezone.utc)
            parsed.append((
                parsed_time,
                timestamp,
            ))
        except (TypeError, ValueError):
            pass
    if parsed:
        return max(parsed, key=lambda pair: pair[0])[1]
    return _timestamp_value(known[0])


def _search_registration_requests(query: dict, search: Optional[str]):
    """Apply the same name/phone/marketer/activity search on the server.

    The page still keeps its local filtering for an immediate UI response, but
    the API must constrain the result before pagination/limits so a followed
    request outside the first loaded page cannot disappear.
    """
    raw = str(search or "").strip()
    if not raw:
        return
    normalized = raw.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")).lower()
    terms = [
        {"customer_name": {"$regex": re.escape(normalized), "$options": "i"}},
        {"marketer_name": {"$regex": re.escape(normalized), "$options": "i"}},
        {"activity_name": {"$regex": re.escape(normalized), "$options": "i"}},
    ]
    reference = normalized.lstrip("#")
    if len(reference) >= 4:
        terms.append({"id": {"$regex": f"^{re.escape(reference)}", "$options": "i"}})
    digits = "".join(c for c in normalized if c.isdigit())
    if len(digits) >= 3:
        # Customer numbers are commonly stored with spaces/dashes.  Match the
        # requested digits while allowing formatting characters between them.
        phone_pattern = r"\D*".join(re.escape(char) for char in digits)
        terms.append({"customer_phone": {"$regex": phone_pattern}})
    query["$or"] = terms


async def _followed_up_evidence(scope: dict) -> dict:
    """Return read-only evidence for the Followed up tab.

    Staff evidence comes only from the explicit contact stop reasons.  The
    automatic evidence comes only from a registration-followup campaign item
    whose durable provider outcome is ``sent`` (provider accepted).  Pending,
    failed, unknown, cancelled and merely opened WhatsApp links are
    deliberately excluded.
    """
    evidence = {}
    contact_rows = await db.registration_requests.find(
        {
            **scope,
            "$or": [
                {"followup_stop_reason": {"$in": list(STAFF_CONTACT_FOLLOWUP_REASONS)}},
                {"followup_staff_contacted_at": {"$exists": True}},
            ],
        },
        {
            "_id": 0, "id": 1, "followup_stop_reason": 1,
            "followup_staff_contacted_at": 1, "followup_contacted_at": 1,
            "followup_stopped_at": 1,
        },
    ).to_list(10000)
    for row in contact_rows:
        request_id = row.get("id")
        if not request_id:
            continue
        entry = evidence.setdefault(request_id, {})
        entry["staff_contacted"] = True
        entry["staff_contacted_at"] = _latest_timestamp(
            row.get("followup_staff_contacted_at"),
            row.get("followup_contacted_at"),
            row.get("followup_stopped_at"),
        )

    # request_ids are written into every newly-created follow-up item.  Do not
    # infer a relationship from a phone number: that could attribute a send
    # to the wrong request, especially for shared household numbers.
    item_query = {
        **scope,
        "communication_kind": "registration_followup",
        "status": "sent",
    }
    items = await db["whatsapp_campaign_job_items"].find(
        item_query,
        {"_id": 0, "source_metadata": 1, "sent_at": 1, "completed_at": 1},
    ).to_list(10000)
    for item in items:
        metadata = item.get("source_metadata") or {}
        request_ids = metadata.get("request_ids") or []
        if isinstance(request_ids, str):
            request_ids = [request_ids]
        if not isinstance(request_ids, (list, tuple, set)):
            continue
        sent_at = _latest_timestamp(item.get("sent_at"), item.get("completed_at"))
        for request_id in request_ids:
            if not request_id:
                continue
            entry = evidence.setdefault(request_id, {})
            entry["automatic_sent"] = True
            entry["automatic_sent_at"] = _latest_timestamp(
                entry.get("automatic_sent_at"), sent_at
            )
    return evidence


async def _sanitize_registration_requests(rows: list, current_user: dict) -> list:
    if await _can_view_registration_request_phones(current_user):
        return rows
    for row in rows:
        row["customer_phone"] = _mask_phone(row.get("customer_phone"))
        row["customer_phone_masked"] = True
    return rows


def _attach_followed_evidence(row: dict, evidence: dict):
    details = evidence.get(row.get("id"))
    if not details:
        return
    types = []
    if details.get("staff_contacted"):
        types.append("staff_contacted")
    if details.get("automatic_sent"):
        types.append("automatic")
    row["followup_types"] = types
    row["followup_staff_contacted"] = bool(details.get("staff_contacted"))
    row["followup_staff_contacted_at"] = details.get("staff_contacted_at")
    row["followup_automatic_sent"] = bool(details.get("automatic_sent"))
    row["followup_automatic_sent_at"] = details.get("automatic_sent_at")
    row['last_contact_at'] = _latest_timestamp(row.get('last_contact_at'), details.get('staff_contacted_at'), details.get('automatic_sent_at'))


async def _registration_invoice_links(rows: list) -> dict:
    """Resolve actual invoice links for registration requests, read-only.

    ``invoice_id`` is the request-side link, while
    ``registration_request_id`` is the invoice-side link written by the
    invoice creation path.  Looking up both makes this safe during recovery
    from an interrupted link write and lets old processed rows be repaired by
    the next normal invoice creation without a bulk migration.

    The returned map contains only invoices that still represent a successful
    conversion.  Cancelled/failed invoices deliberately do not count.
    """
    request_ids = [row.get("id") for row in rows if row.get("id")]
    request_invoice_ids = [
        row.get("invoice_id") for row in rows if row.get("invoice_id")
    ]
    if not request_ids and not request_invoice_ids:
        return {}

    terms = []
    if request_ids:
        terms.append({"registration_request_id": {"$in": request_ids}})
    if request_invoice_ids:
        terms.append({"id": {"$in": request_invoice_ids}})
    invoices = await db.invoices.find(
        {"$or": terms},
        {
            "_id": 0,
            "id": 1,
            "registration_request_id": 1,
            "status": 1,
            "branch_id": 1,
        },
    ).to_list(max(len(request_ids) + len(request_invoice_ids), 100))

    by_request_id = {}
    request_by_invoice_id = {
        row.get("invoice_id"): row
        for row in rows
        if row.get("invoice_id")
    }
    request_by_id = {row.get("id"): row for row in rows if row.get("id")}
    for invoice in invoices:
        if invoice.get("status") in INVALID_REGISTRATION_INVOICE_STATUSES:
            continue
        invoice_id = invoice.get("id")
        request_id = invoice.get("registration_request_id")
        request = request_by_id.get(request_id) or request_by_invoice_id.get(invoice_id)
        if not request or not invoice_id:
            continue
        # A link from another branch must never satisfy this request.  This is
        # defense in depth for admin reads and protects a future cross-branch
        # invoice import from changing queue state.
        request_branch = request.get("branch_id")
        if request_branch and invoice.get("branch_id") != request_branch:
            continue
        by_request_id[request["id"]] = invoice
    return by_request_id


async def _normalize_registration_request_rows(rows: list) -> list:
    """Normalize queue status from the authoritative invoice relationship.

    This is intentionally a safe read normalization: no historical document
    is mutated.  It fixes the old ``process -> prefill`` behavior where a
    request could say ``processed`` even though staff cancelled the invoice
    dialog or invoice creation failed.
    """
    links = await _registration_invoice_links(rows)
    normalized = []
    for source in rows:
        row = dict(source)
        request_id = row.get("id")
        invoice = links.get(request_id)
        raw_status = row.get("status") or "pending"
        if invoice:
            row["invoice_id"] = invoice.get("id")
            row["invoice_status"] = invoice.get("status") or "pending"
            # Archived is a user-controlled terminal view and must stay
            # archived even when an invoice was created afterwards.
            if raw_status not in {"archived", "rejected"}:
                row["status"] = "processed"
        elif raw_status == "processed":
            # Do not expose a stale processed state for an orphaned historical
            # request.  Leave archived/rejected untouched below.
            row.pop("invoice_id", None)
            row.pop("invoice_status", None)
            row["status"] = "pending"
        elif raw_status in {"pending", "archived", "rejected"}:
            row["status"] = raw_status
        if (
            raw_status == "archived"
            and row.get("archived_from") == "processed"
            and not invoice
        ):
            # Restoring a legacy processed-without-invoice archive must return
            # to Pending, not attempt the forbidden direct processed state.
            row["archived_from"] = "pending"
        normalized.append(row)
        row['workflow_stage'] = ('registered' if invoice and invoice.get('status') == 'paid' else
                                 'awaiting_payment' if invoice else
                                 'contacted' if row.get('followup_staff_contacted_at') or row.get('followup_stop_reason') in STAFF_CONTACT_FOLLOWUP_REASONS else 'new')
    return normalized


async def _attach_phone_matched_members(rows: list, current_user: dict) -> list:
    """Enrich requests in every tab with current same-branch member matches.

    The relationship is deliberately resolved on every read rather than
    persisted on the request: a phone is only matching evidence, not durable
    member or invoice identity. All candidate members are loaded in one query
    so shared family numbers can return every sibling without an N+1 lookup.
    """
    candidates = [
        row for row in rows
        if row.get("branch_id")
        and row.get("customer_phone")
    ]
    if not candidates or not await _can_open_members(current_user):
        return rows

    from services.registration_followups import normalize_phone

    request_keys = {
        (row.get("branch_id"), normalize_phone(row.get("customer_phone")))
        for row in candidates
    }
    request_keys = {key for key in request_keys if key[1]}
    if not request_keys:
        return rows

    branch_ids = list({branch_id for branch_id, _phone in request_keys})
    members = await db.members.find(
        {"branch_id": {"$in": branch_ids}},
        {
            "_id": 0, "id": 1, "name": 1, "name_ar": 1,
            "member_code": 1, "branch_id": 1, "phone": 1,
        },
    ).to_list(10000)
    members_by_key = {}
    for member in members:
        key = (member.get("branch_id"), normalize_phone(member.get("phone")))
        if not key[1] or key not in request_keys or not member.get("id"):
            continue
        members_by_key.setdefault(key, []).append({
            "id": member["id"],
            "name": member.get("name_ar") or member.get("name") or "",
            "code": member.get("member_code") or "",
        })

    for row in candidates:
        key = (row.get("branch_id"), normalize_phone(row.get("customer_phone")))
        matches = members_by_key.get(key)
        if matches:
            row["matching_members"] = matches
    return rows


def _academy_name() -> str:
    """Public display name of the current tenant (resolved by middleware from
    X-Tenant-Slug / subdomain). Only the name is exposed on public pages."""
    t = get_current_tenant() or {}
    return t.get("name", "") or ""


# ---- Activities derived from the Levels day pages -------------------------
# The public form should offer the REAL activities the academy runs, exactly
# as they appear on the Levels/Schedule day pages. There, an activity has no
# stored id: it is the prefix of `level.activity_name`, stored as
# "<activity> - <time slot>". These tables/functions MIRROR the frontend
# parser in LevelsPage.js (parseActivityName / matchBuiltInActivityExact):
# keep them in sync or the form will show different activities than the app.

# A prefix is a built-in ONLY when it IS the sport name itself (exact match,
# after whitespace-normalization). Qualified names like "سباحه سيدات" are
# distinct custom activities and must stay their own choice.
_BUILTIN_EXACT_NAMES = {
    "swimming": ["سباحة", "سباحه", "السباحة", "السباحه", "swimming", "swim"],
    "football": ["كرة القدم", "كرة قدم", "كره القدم", "كره قدم", "القدم", "قدم", "football"],
    "karate": ["كاراتيه", "الكاراتيه", "كاراتية", "الكاراتية", "كارتيه", "الكارتيه", "karate"],
}
# Canonical display labels for the built-ins (what the Levels cards show).
_BUILTIN_DISPLAY = {
    "swimming": {"name_ar": "السباحة", "name": "Swimming"},
    "football": {"name_ar": "كرة القدم", "name": "Football"},
    "karate": {"name_ar": "الكاراتيه", "name": "Karate"},
}


def _match_builtin_exact(prefix: str):
    s = " ".join((prefix or "").strip().lower().split())
    for act_id, names in _BUILTIN_EXACT_NAMES.items():
        if s in names:
            return act_id
    return None


def _match_builtin_keyword(name: str):
    """Legacy matcher for separator-less names only (mirrors the frontend)."""
    s = (name or "").lower()
    if "سباح" in s or "swim" in s:
        return "swimming"
    if "قدم" in s or "foot" in s:
        return "football"
    if "كارات" in s or "karate" in s:
        return "karate"
    return None


def _activities_from_levels(activity_names) -> list:
    """Distinct activities (as shown on the Levels day pages) from raw
    level.activity_name values. Same shape the endpoint already returns for
    db.activities entries ({id, name, name_ar}) so the frontend needs no
    change. Separator-less legacy names only count via the keyword matcher
    (never promoted to a custom activity, e.g. a bare "الساعة 4")."""
    seen = set()
    out = []
    for raw in activity_names:
        nm = (raw or "").strip()
        if not nm:
            continue
        if " - " in nm:
            prefix = nm.split(" - ", 1)[0].strip()
            built_in = _match_builtin_exact(prefix)
            if built_in:
                key, disp = built_in, _BUILTIN_DISPLAY[built_in]
            elif prefix:
                key, disp = prefix, {"name_ar": prefix, "name": prefix}
            else:
                continue
        else:
            built_in = _match_builtin_keyword(nm)
            if not built_in:
                continue
            key, disp = built_in, _BUILTIN_DISPLAY[built_in]
        if key in seen:
            continue
        seen.add(key)
        out.append({"id": "", "name": disp["name"], "name_ar": disp["name_ar"]})
    out.sort(key=lambda a: a["name_ar"])
    return out

# ============ MODELS ============

class PublicRegistrationCreate(BaseModel):
    customer_name: str
    customer_phone: str
    age: int
    expected_start_date: str
    nationality: Optional[str] = ""
    activity_id: Optional[str] = ""
    activity_name: Optional[str] = ""
    preferred_days: List[str] = []
    preferred_time: Optional[str] = ""
    notes: Optional[str] = ""
    referral_code: Optional[str] = ""
    member_referral_code: Optional[str] = ""
    source: Optional[str] = ""


class StaffRegistrationCreate(PublicRegistrationCreate):
    branch_id: str

class RegistrationRequestUpdate(BaseModel):
    status: str
    reason: str = Field(default='', max_length=500)


class RegistrationFollowupStop(BaseModel):
    reason: str


# ============ PUBLIC ROUTES (no auth) ============

def _registration_slug(branch: dict) -> str:
    label = unicodedata.normalize("NFKD", branch.get("public_name") or branch.get("name") or "")
    label = label.encode("ascii", "ignore").decode().lower()
    label = re.sub(r"\bbranch\b", "", label)
    label = re.sub(r"[^a-z0-9]+", "-", label).strip("-")
    if len(label) > 32:
        label = label[:33].rsplit("-", 1)[0].rstrip("-")[:32]
    label = label or "branch"
    suffix = re.sub(r"[^a-z0-9]", "", (branch.get("code_prefix") or "").lower())
    suffix = suffix[:12] or hashlib.sha256(branch["id"].encode()).hexdigest()[:8]
    return f"{label}-{suffix}"


def _friendly_registration_slug(slug: str) -> str:
    words = [word for word in slug.split("-") if word not in {"school", "branch", "educational"}]
    if len(words) > 1 and re.fullmatch(r"b\d+", words[-1]):
        words.pop()
    return "-".join(words) or slug


@router.post("/registration-links/{branch_id}")
async def create_registration_link(branch_id: str, current_user: dict = Depends(get_current_user)):
    scope = require_branch_scope(current_user, branch_id)
    if scope and scope != branch_id:
        raise HTTPException(status_code=403, detail="Branch access denied")
    branch = await db.branches.find_one({"id": branch_id}, {"_id": 0})
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")
    await db.public_registration_links.create_index("slug", unique=True)
    try:
        link = await db.public_registration_links.find_one_and_update(
            {"_id": branch_id},
            {"$setOnInsert": {"branch_id": branch_id, "slug": _registration_slug(branch)}},
            upsert=True, return_document=ReturnDocument.AFTER,
        )
    except DuplicateKeyError:
        link = await db.public_registration_links.find_one({"_id": branch_id})
        if not link:
            raise HTTPException(status_code=409, detail="تعذّر إنشاء رابط فريد لهذا الفرع")
    # Upgrade existing URLs once, retaining their old address as an alias.
    # Derive from the saved slug so a later branch rename never changes its URL.
    if link.get("slug_version", 1) < 2:
        await db.public_registration_links.create_index("aliases", unique=True, sparse=True)
        candidate = _friendly_registration_slug(link["slug"])
        owner = await db.public_registration_links.find_one({
            "$or": [{"slug": candidate}, {"aliases": candidate}], "_id": {"$ne": branch_id},
        })
        if owner:
            candidate = link["slug"]
        try:
            upgraded = await db.public_registration_links.find_one_and_update(
                {"_id": branch_id, "slug": link["slug"]},
                {"$set": {"slug": candidate, "slug_version": 2},
                 "$addToSet": {"aliases": {"$each": [link["slug"], candidate]}}},
                return_document=ReturnDocument.AFTER,
            )
            link = upgraded or await db.public_registration_links.find_one({"_id": branch_id})
        except DuplicateKeyError:
            # A competing branch claimed the shorter name; keep the stable URL.
            link = await db.public_registration_links.find_one({"_id": branch_id})
    return {"slug": link["slug"]}


@router.get("/public/registration-link/{slug}")
async def resolve_registration_link(slug: str):
    link = await db.public_registration_links.find_one({"$or": [{"slug": slug}, {"aliases": slug}]})
    if not link:
        raise HTTPException(status_code=404, detail="Registration link not found")
    return await public_get_registration_branch(link["branch_id"])

@router.get("/public/branches")
async def public_list_branches():
    """Return all branches for the tenant so the public form can let the
    visitor pick a branch. Tenant is resolved by the middleware from the
    X-Tenant-Slug header / subdomain."""
    branches = await db.branches.find(
        {}, {"_id": 0, "id": 1, "name": 1, "name_ar": 1, "public_name": 1, "phone": 1, "location_url": 1}
    ).to_list(500)
    # Only expose a public-facing label. When a branch has a custom public_name we
    # return it as the name so the internal branch name is never sent to the public
    # page; otherwise we fall back to the normal branch name.
    public_branches = []
    for b in branches:
        label = (b.get("public_name") or "").strip()
        public_branches.append({
            "id": b["id"],
            "name": label or b.get("name") or "",
            "name_ar": label or b.get("name_ar") or b.get("name") or "",
            "phone": (b.get("phone") or "").strip(),
            "location_url": _safe_location_url(b.get("location_url")),
        })
    return {"branches": public_branches, "academy_name": _academy_name()}


@router.get("/public/registration/{branch_id}")
async def public_get_registration_branch(branch_id: str):
    """Return the branch name and the activities available for that branch so
    the public form can present activity choices. Tenant is resolved by the
    middleware from the X-Tenant-Slug header / subdomain."""
    branch = await db.branches.find_one({"id": branch_id}, {"_id": 0, "id": 1, "name": 1, "name_ar": 1, "public_name": 1, "phone": 1, "location_url": 1, "gallery_images": 1})
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")

    # Preferred source: the REAL activities the branch runs, exactly as they
    # appear on the Levels/Schedule day pages (derived from the branch's
    # levels). Branch-own levels win; shared/legacy (branch_id null/missing)
    # levels are the fallback pool — mirrors the per-branch rule below.
    level_rows = await db.levels.find(
        {
            "$or": [{"branch_id": branch_id}, {"branch_id": None}, {"branch_id": {"$exists": False}}],
            # Closed levels don't offer registration (missing field = active).
            "is_active": {"$ne": False},
        },
        {"_id": 0, "activity_name": 1, "branch_id": 1},
    ).to_list(3000)
    own_rows = [r for r in level_rows if (r.get("branch_id") or "") == branch_id]
    pool = own_rows if own_rows else [r for r in level_rows if not (r.get("branch_id") or "")]
    activities = _activities_from_levels(r.get("activity_name") for r in pool)

    if not activities:
        # Fallback (branch has no levels yet): the activities collection.
        # Branch-scoped + shared/legacy (branch_id null/missing); when the
        # branch has activities of its own show ONLY those. Only names are
        # exposed to the public page (no fees or internal data).
        acts = await db.activities.find(
            {
                "$or": [{"branch_id": branch_id}, {"branch_id": None}, {"branch_id": {"$exists": False}}],
                "is_active": {"$ne": False},
            },
            {"_id": 0, "id": 1, "name": 1, "name_ar": 1, "branch_id": 1},
        ).to_list(200)
        branch_own = [a for a in acts if (a.get("branch_id") or "") == branch_id]
        activities = branch_own if branch_own else [a for a in acts if not (a.get("branch_id") or "")]
        for a in activities:
            a.pop("branch_id", None)

    # Expose only the public-facing label so the internal branch name is never
    # sent to the public page; fall back to the normal name when no public_name.
    _label = (branch.get("public_name") or "").strip()
    return {
        "branch": {
            "id": branch["id"],
            "name": _label or branch.get("name", ""),
            "name_ar": _label or branch.get("name_ar", "") or branch.get("name", ""),
            "phone": (branch.get("phone") or "").strip(),
            "location_url": _safe_location_url(branch.get("location_url")),
            "gallery_images": [url for url in (branch.get("gallery_images") or []) if isinstance(url, str) and url.startswith("/uploads/branch_photos/")],
        },
        "activities": activities,
        "academy_name": _academy_name(),
    }


async def _queue_branch_registration_alert(branch: dict, request: dict) -> None:
    """Notify the branch about a public-link request without delaying its receipt."""
    from services import whatsapp_bulk_jobs

    branch_id = branch["id"]
    recipient = (normalize_phone(branch.get("support_whatsapp"))
                 or normalize_phone(branch.get("phone")))
    if not recipient:
        logger.info("Registration alert skipped: no WhatsApp number for branch %s", branch_id)
        return
    config = await db.whatsapp_branch_configs.find_one(
        {"branch_id": branch_id}, {"_id": 0}
    )
    provider = (config or {}).get("provider") or "meta_cloud"
    if provider not in {"waha", "whatsflow", "meta_cloud"} or not (config or {}).get("enabled"):
        logger.info("Registration alert skipped: WhatsApp is not enabled for branch %s", branch_id)
        return
    if provider == "meta_cloud" and not (
        config.get("message_template_name")
        and config.get("single_variable_template_confirmed")
    ):
        logger.info("Registration alert skipped: Meta template is not approved for branch %s", branch_id)
        return
    def one_line(value) -> str:
        return " ".join(str(value or "").split())[:120] or "-"

    message = (
        "طلب تسجيل جديد من رابط الفرع\n"
        f"الفرع: {one_line(branch.get('name_ar') or branch.get('name'))}\n"
        f"الاسم: {one_line(request['customer_name'])}\n"
        f"الجوال: {one_line(request['customer_phone'])}\n"
        f"النشاط: {one_line(request.get('activity_name') or 'غير محدد')}\n"
        f"تاريخ البداية المتوقع: {request['expected_start_date']}\n"
        f"رقم الطلب: {request['id'][:8].upper()}\n"
        "راجع الطلب في لوحة التحكم ← طلبات التسجيل."
    )
    await whatsapp_bulk_jobs.enqueue(
        branch_id, provider,
        [{"phone": recipient, "message": message,
          "communication_kind": "branch_registration_alert",
          "source": "branch_registration_alert",
          "source_metadata": {"request_id": request["id"]}}],
        f"branch-registration-alert-{request['id']}",
        kind="branch_registration_alert", source="branch_registration_alert",
    )


async def _create_registration_request(branch_id: str, payload: PublicRegistrationCreate, *, staff_user_id: str = ""):
    """Both entry points create the same pending request; no member is created."""
    branch = await db.branches.find_one(
        {"id": branch_id},
        {"_id": 0, "id": 1, "name": 1, "name_ar": 1, "phone": 1, "support_whatsapp": 1},
    )
    if not branch:
        raise HTTPException(status_code=404, detail="Branch not found")

    name = (payload.customer_name or "").strip()
    phone = (payload.customer_phone or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="الاسم مطلوب")
    digits = "".join(c for c in phone if c.isdigit())
    if len(digits) < 8:
        raise HTTPException(status_code=400, detail="رقم الموبايل غير صحيح")
    nationality = (payload.nationality or "").strip()
    if not nationality:
        raise HTTPException(status_code=400, detail="الجنسية مطلوبة")
    if payload.age < 1 or payload.age > 100:
        raise HTTPException(status_code=400, detail="العمر يجب أن يكون بين سنة و100 سنة")
    try:
        datetime.strptime(payload.expected_start_date, "%Y-%m-%d")
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="تاريخ البداية المتوقع مطلوب وغير صحيح")

    # The public form needs a spam cap. Staff may enter several siblings with
    # the same guardian, age and start date in one sitting.
    if not staff_user_id:
        one_hour_ago = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
        recent = await db.registration_requests.count_documents({
            "branch_id": branch_id,
            "customer_phone": phone,
            "age": payload.age,
            "expected_start_date": payload.expected_start_date,
            "created_at": {"$gte": one_hour_ago},
        })
        if recent >= 3:
            raise HTTPException(status_code=429, detail="تم استلام طلبك بالفعل. برجاء الانتظار قبل إرسال طلب جديد.")

    from services import registration_followups
    followup_fields = await registration_followups.enrollment_fields_for_new(
        branch_id, phone
    )
    created_at = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": str(uuid.uuid4()),
        "customer_name": name,
        "customer_phone": phone,
        "age": payload.age,
        "nationality": nationality,
        "activity_id": (payload.activity_id or "").strip(),
        "activity_name": (payload.activity_name or "").strip(),
        "preferred_days": [d for d in (payload.preferred_days or []) if d],
        "preferred_time": (payload.preferred_time or "").strip(),
        "notes": (payload.notes or "").strip(),
        "branch_id": branch_id,
        "expected_start_date": payload.expected_start_date,
        "status": "pending",
        # Track where the request came from. "social_ad" = the all-branches
        # link shared in social-media ads; anything else falls back to the
        # normal public link so we never store arbitrary client-supplied values.
        "source": "staff" if staff_user_id else "social_ad" if (payload.source or "").strip().lower() in ("social", "social_ad") else "public_link",
        "created_at": created_at,
        **followup_fields,
    }
    if staff_user_id:
        doc["created_by_user_id"] = staff_user_id
        doc["followup_status"] = "stopped"
        doc["followup_stop_reason"] = "staff_contacted"
        doc["followup_staff_contacted_at"] = created_at
        doc["followup_stopped_at"] = created_at

    # Marketer (affiliate) referral: attach the marketer if the link carried a
    # valid, active referral code so the supervisor sees it and the discount +
    # commission flow through to the first invoice.
    ref_code = (payload.referral_code or "").strip()
    if ref_code:
        marketer = await db.marketers.find_one(
            {"referral_code": ref_code, "status": {"$ne": "inactive"}},
            {"_id": 0, "id": 1, "name": 1, "discount_percent": 1, "commission_percent": 1, "branch_id": 1, "branch_ids": 1},
        )
        # Only attach if the marketer belongs to this branch or is shared
        # (no branch restriction). Prevents cross-branch referral attribution.
        m_branch_ids = (marketer or {}).get("branch_ids") or []
        m_branch = (marketer or {}).get("branch_id")
        if m_branch_ids:
            branch_ok = branch_id in m_branch_ids
        else:
            branch_ok = (not m_branch) or (m_branch == branch_id)
        if marketer and branch_ok:
            doc["marketer_id"] = marketer["id"]
            doc["referral_code"] = ref_code
            doc["marketer_name"] = marketer.get("name", "")
            doc["marketer_discount_percent"] = marketer.get("discount_percent", 0)
            doc["marketer_commission_percent"] = marketer.get("commission_percent", 0)

    member_code = (payload.member_referral_code or '').strip().upper()
    if member_code:
        from services.member_referrals import valid_referrer, clean_code
        member_code = clean_code(member_code)
        referrer = await valid_referrer(db, member_code, new_phone=doc['customer_phone'])
        if not referrer:
            raise HTTPException(status_code=400, detail='كود إحالة الصديق غير صحيح أو يخص نفس الأسرة')
        doc['member_referral_code'] = member_code
        doc['member_referrer_id'] = referrer['id']

    await db.registration_requests.insert_one(doc)

    # Only public submissions need a new-request alert; the staff member who
    # entered a request is already on its journey page.
    if not staff_user_id:
        try:
            from routes.push_notifications import send_push_to_admins, NotificationPayload
            activity_txt = doc["activity_name"] or "بدون نشاط محدد"
            push_payload = NotificationPayload(
                title="طلب تسجيل جديد",
                body=f"{name} — {activity_txt}",
                url="/admin/registration-requests",
                tag="registration-request",
                title_en="New registration request",
                body_en=f"{name} — {doc['activity_name'] or 'no activity'}",
            )
            await send_push_to_admins(push_payload, branch_id=branch_id)
        except Exception:
            pass

        # The ad's all-branches form and staff entry have separate workflows;
        # only the branch's own public link alerts its WhatsApp number.
        if doc["source"] == "public_link":
            try:
                await _queue_branch_registration_alert(branch, doc)
            except Exception as exc:
                logger.warning(
                    "Could not queue registration alert for branch %s request %s: %s",
                    branch_id, doc["id"], type(exc).__name__,
                )

    return {"success": True, "message": "تم استلام طلب التسجيل بنجاح", "request_number": doc["id"][:8].upper(), "request_id": doc["id"]}


@router.post("/public/registration/{branch_id}")
async def public_create_registration(branch_id: str, payload: PublicRegistrationCreate):
    result = await _create_registration_request(branch_id, payload)
    result.pop("request_id", None)
    return result


@router.post("/registration-requests")
async def staff_create_registration(payload: StaffRegistrationCreate, current_user: dict = Depends(get_current_user)):
    if not current_user.get("is_admin"):
        user = await db.users.find_one({"id": current_user.get("user_id")}, {"_id": 0, "permissions": 1})
        if "invoices" not in (user or {}).get("permissions", []):
            raise HTTPException(status_code=403, detail="Invoice access required")
    branch_id = resolve_branch_filter(current_user, payload.branch_id)
    if not current_user.get("is_admin") and branch_id != payload.branch_id:
        raise HTTPException(status_code=403, detail="Branch access denied")
    return await _create_registration_request(payload.branch_id, payload, staff_user_id=current_user.get("user_id") or "staff")


# ============ ADMIN ROUTES (auth + branch scope) ============

@router.get("/registration-requests/count")
async def count_pending_registration_requests(
    branch_filter: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """Lightweight count of pending requests for the sidebar badge."""
    # Historical rows may still say "processed" even though the old
    # prefill-only flow never produced an invoice.  Include both candidate
    # states, then apply the same authoritative read normalization as the list
    # endpoint.  This deliberately performs no data migration.
    effective_branch = resolve_branch_filter(current_user, branch_filter)
    query: dict = {"status": {"$in": ["pending", "processed"]}}
    if effective_branch:
        query["branch_id"] = effective_branch
    rows = await db.registration_requests.find(query, {"_id": 0}).to_list(2000)
    normalized = await _normalize_registration_request_rows(rows)
    count = sum(1 for row in normalized if row.get("status") == "pending")
    return {"count": count}


@router.get("/registration-requests")
async def list_registration_requests(
    branch_filter: Optional[str] = None,
    status: Optional[str] = "pending",
    current_user: dict = Depends(get_current_user),
    search: Optional[str] = None,
):
    effective_branch = resolve_branch_filter(current_user, branch_filter)
    query: dict = {}
    if effective_branch:
        query["branch_id"] = effective_branch
    followed_evidence = await _followed_up_evidence(
        {"branch_id": effective_branch} if effective_branch else {}
    )
    if status == "followed_up":
        # This intentionally does not constrain request status.  A follow-up
        # can be recorded while pending and the request can later be
        # processed, rejected, or archived; all such rows belong in this
        # history tab.
        query["id"] = {"$in": list(followed_evidence)}
    elif status and status != "all":
        if status in {"pending", "processed"}:
            # The status filter is applied after read normalization so an old
            # processed-without-invoice row appears in Pending.
            query["status"] = {"$in": ["pending", "processed"]}
        else:
            query["status"] = status
    elif status == "all":
        # "الكل" tab shows active requests only; archived ones live in their own tab
        # and historical processed-without-invoice rows are normalized below.
        query["status"] = {"$in": ["pending", "processed", "rejected"]}

    _search_registration_requests(query, search)
    requests = await db.registration_requests.find(query, {"_id": 0}).sort("created_at", -1).to_list(2000)
    requests = await _normalize_registration_request_rows(requests)
    from services.registration_queue import enrich_queue
    # Use all live siblings to derive the same quiet-hours due time as the scheduler.
    family_rows = await db.registration_requests.find(
        {**({'branch_id': effective_branch} if effective_branch else {}), 'status': 'pending'}, {'_id': 0}
    ).to_list(None)
    enrich_queue(family_rows)
    family_meta = {row['id']: row for row in family_rows}
    enrich_queue(requests)
    for row in requests:
        source = family_meta.get(row['id'])
        if source:
            for key in ('next_followup_at', 'followup_overdue'):
                row[key] = source[key]
    if status and status != "all" and status != "followed_up":
        requests = [request for request in requests if request.get("status") == status]
    elif status == "all":
        requests = [request for request in requests if request.get("status") != "archived"]
    if followed_evidence:
        for request in requests:
            _attach_followed_evidence(request, followed_evidence)
    requests = await _attach_phone_matched_members(requests, current_user)
    return await _sanitize_registration_requests(requests, current_user)


@router.get('/registration-requests/overview')
async def registration_queue_overview(branch_filter: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    branch = resolve_branch_filter(current_user, branch_filter)
    scope = {'branch_id': branch} if branch else {}
    rows = await db.registration_requests.find(scope, {'_id': 0}).to_list(None)
    rows = await _normalize_registration_request_rows(rows)
    from services.registration_queue import enrich_queue
    enrich_queue(rows)
    active = [r for r in rows if r.get('status') not in {'archived', 'rejected'}]
    return {'new': sum(r['workflow_stage'] == 'new' for r in active),
            'overdue': sum(r.get('followup_overdue', False) for r in active),
            'contacted': sum(r['workflow_stage'] == 'contacted' for r in active),
            'awaiting_payment': sum(r['workflow_stage'] == 'awaiting_payment' for r in active),
            'registered': sum(r['workflow_stage'] == 'registered' for r in active)}


@router.get('/registration-requests/assignees')
async def registration_assignees(branch_filter: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    branch = resolve_branch_filter(current_user, branch_filter)
    users = await db.users.find({}, {'_id': 0, 'id': 1, 'name': 1, 'name_ar': 1, 'username': 1, 'branch_id': 1, 'branch_ids': 1, 'is_admin': 1, 'is_active': 1}).to_list(None)
    return [{'id': u['id'], 'name': u.get('name_ar') or u.get('name') or u.get('username'),
             'branch_ids': u.get('branch_ids') or [u.get('branch_id')], 'is_admin': bool(u.get('is_admin'))}
            for u in users if u.get('is_active') is not False and (not branch or u.get('is_admin') or branch in (u.get('branch_ids') or [u.get('branch_id')]))]


class RegistrationManagementUpdate(BaseModel):
    assignee_id: Optional[str] = None
    note: str = Field(default='', max_length=2000)
    expected_assignee_id: Optional[str] = None


@router.patch('/registration-requests/{req_id}/management')
async def manage_registration_request(req_id: str, payload: RegistrationManagementUpdate, current_user: dict = Depends(get_current_user)):
    req = await db.registration_requests.find_one({'id': req_id}, {'_id': 0})
    if not req:
        raise HTTPException(404, 'الطلب غير موجود')
    scope = require_branch_scope(current_user)
    if scope and req.get('branch_id') != scope:
        raise HTTPException(403, 'غير مصرح لك بهذا الطلب')
    assignee = None
    if payload.assignee_id:
        assignee = await db.users.find_one({'id': payload.assignee_id}, {'_id': 0})
        if not assignee or assignee.get('is_active') is False or not (assignee.get('is_admin') or req.get('branch_id') in (assignee.get('branch_ids') or [assignee.get('branch_id')])):
            raise HTTPException(400, 'الموظف غير متاح لهذا الفرع')
    now = datetime.now(timezone.utc).isoformat()
    name = current_user.get('name') or current_user.get('username') or 'موظف'
    update = {'$set': {'assignee_id': payload.assignee_id or None, 'assignee_name': (assignee or {}).get('name_ar') or (assignee or {}).get('name') or (assignee or {}).get('username') or '', 'updated_at': now}}
    events = []
    if (req.get('assignee_id') or None) != (payload.assignee_id or None):
        events.append({'at': now, 'actor': name, 'text': 'تغيير المسؤول: ' + (update['$set']['assignee_name'] or 'دون مسؤول')})
    if payload.note.strip():
        events.append({'at': now, 'actor': name, 'text': payload.note.strip()})
    if events:
        update['$push'] = {'staff_history': {'$each': events, '$slice': -100}}
    result = await db.registration_requests.update_one({'id': req_id, 'assignee_id': payload.expected_assignee_id or None}, update)
    if not result.matched_count:
        raise HTTPException(409, 'تغيّر المسؤول بواسطة موظف آخر؛ حدّث الصفحة قبل الحفظ')
    return {'success': True}


@router.put("/registration-requests/{req_id}")
async def update_registration_request(
    req_id: str,
    payload: RegistrationRequestUpdate,
    current_user: dict = Depends(get_current_user),
):
    allowed_statuses = {"pending", "processed", "rejected", "archived"}
    if payload.status not in allowed_statuses:
        raise HTTPException(status_code=400, detail="حالة غير صحيحة")

    req = await db.registration_requests.find_one(
        {"id": req_id}, {"_id": 0, "id": 1, "branch_id": 1, "customer_phone": 1,
                         "status": 1, "archived_from": 1, "invoice_id": 1}
    )
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    scope = require_branch_scope(current_user)
    if scope and req.get("branch_id") != scope:
        raise HTTPException(status_code=403, detail="غير مصرح لك بهذا الطلب")

    if payload.status == "processed":
        if req.get("status") == "archived":
            raise HTTPException(
                status_code=409,
                detail="الطلب مؤرشف؛ أعده من الأرشيف أولاً",
            )
        linked = await _registration_invoice_links([req])
        if req_id not in linked:
            raise HTTPException(
                status_code=409,
                detail="لا يمكن إنهاء الطلب قبل إنشاء فاتورة مرتبطة به",
            )

    update: dict = {"status": payload.status}
    if payload.status == "archived":
        # Remember what it was so restoring puts it back in the right tab.
        if req.get("status") != "archived":
            update["archived_from"] = req.get("status") or "pending"
        update["archived_at"] = datetime.now(timezone.utc).isoformat()
        if payload.reason.strip():
            update['archived_reason'] = payload.reason.strip()
            update['archived_by'] = current_user.get('name') or current_user.get('username') or 'موظف'
    await db.registration_requests.update_one({"id": req_id}, {"$set": update})
    if payload.status in {"processed", "rejected", "archived"}:
        from services import registration_followups
        await registration_followups.stop_request(req, "request_closed")
    return {"success": True}


@router.post("/registration-requests/{req_id}/followup-stop")
async def stop_registration_followup(
    req_id: str,
    payload: RegistrationFollowupStop,
    current_user: dict = Depends(get_current_user),
):
    if payload.reason not in {"contacted", "opted_out"}:
        raise HTTPException(status_code=400, detail="Invalid follow-up stop reason")
    req = await db.registration_requests.find_one({"id": req_id}, {"_id": 0})
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    scope = require_branch_scope(current_user)
    if scope and req.get("branch_id") != scope:
        raise HTTPException(status_code=403, detail="غير مصرح لك بهذا الطلب")
    from services import registration_followups
    await registration_followups.stop_request(req, payload.reason)
    now = datetime.now(timezone.utc).isoformat()
    actor = current_user.get('name') or current_user.get('username') or 'موظف'
    await db.registration_requests.update_one(
        {'id': req_id},
        {'$push': {'staff_history': {'$each': [{
            'at': now, 'actor': actor,
            'text': 'تأكيد التواصل مع العميل' if payload.reason == 'contacted' else 'تأكيد طلب عدم التواصل',
        }], '$slice': -100}}},
    )
    updated = await db.registration_requests.find_one({"id": req_id}, {"_id": 0})
    if not updated:
        raise HTTPException(status_code=404, detail="Request not found")
    sanitized = await _sanitize_registration_requests([updated], current_user)
    return sanitized[0]


@router.delete("/registration-requests/{req_id}")
async def delete_registration_request(
    req_id: str,
    current_user: dict = Depends(get_current_user),
):
    req = await db.registration_requests.find_one(
        {"id": req_id}, {"_id": 0, "id": 1, "branch_id": 1, "customer_phone": 1})
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    scope = require_branch_scope(current_user)
    if scope and req.get("branch_id") != scope:
        raise HTTPException(status_code=403, detail="غير مصرح لك بهذا الطلب")

    from services import registration_followups
    await registration_followups.stop_request(req, "request_deleted")
    await db.registration_requests.delete_one({"id": req_id})
    return {"success": True}
