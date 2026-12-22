"""Rate-limited operational alerts for provider failures."""

import logging
import uuid
from datetime import datetime, timezone

logger = logging.getLogger(__name__)


async def record_provider_failure(db, *, kind: str, branch_id: str, detail: str) -> bool:
    """Queue at most one alert per branch and failure kind every 30 minutes."""
    now = datetime.now(timezone.utc)
    timestamp = now.isoformat()
    window = int(now.timestamp()) // 1800
    key = f"{kind}:{branch_id}:{window}"
    title = "تعذر مزامنة محادثات واتساب" if kind == "waha_snapshot" else "تعذر تحميل رسائل واتساب"
    body = f"الفرع: {branch_id}؛ المصدر: WAHA؛ السبب: {detail}"
    try:
        result = await db["ops_alerts"].update_one(
            {"event_key": key},
            {"$setOnInsert": {
                "id": str(uuid.uuid4()), "event_key": key, "branch_id": branch_id,
                "kind": kind, "title": title, "body": body, "severity": "error",
                "created_at": timestamp, "acknowledged": False, "attempts": 0,
                "next_attempt_at": timestamp, "delivered_email": False,
                "delivered_whatsapp": False, "last_error": "", "delivery_status": "pending",
            }}, upsert=True,
        )
        if result.upserted_id is None:
            return False
        admins = await db["users"].find({"is_admin": True}, {"id": 1, "_id": 0}).to_list(50)
        for admin in admins:
            try:
                await db["notifications"].insert_one({
                    "id": str(uuid.uuid4()), "user_id": admin["id"],
                    "type": f"ops_alert.{kind}", "title": title,
                    "message": body, "severity": "error", "is_read": False,
                    "created_at": timestamp,
                })
            except Exception:
                logger.exception("Could not add WAHA failure notification branch=%s", branch_id)
        return True
    except Exception:
        logger.exception("Could not persist WAHA failure alert branch=%s kind=%s", branch_id, kind)
        return False
