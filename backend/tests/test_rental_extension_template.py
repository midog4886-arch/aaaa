import asyncio
from types import SimpleNamespace

from routes import rentals


def test_extension_starts_after_last_active_session_and_keeps_weekday_times(monkeypatch):
    rows = [
        {"id": "a", "recurring_group_id": "group", "branch_id": "branch", "coach_id": "coach", "status": "active", "date": "2026-12-14", "weekday": "monday", "start_hour": 13, "duration_hours": 1, "persons_count": 7, "lane_number": 1},
        {"id": "b", "recurring_group_id": "group", "branch_id": "branch", "coach_id": "coach", "status": "active", "date": "2026-12-15", "weekday": "tuesday", "start_hour": 16, "duration_hours": 2, "persons_count": 5, "lane_number": 1},
        {"id": "c", "recurring_group_id": "group", "branch_id": "branch", "coach_id": "coach", "status": "cancelled", "date": "2026-12-22", "weekday": "tuesday", "start_hour": 16, "lane_number": 1},
    ]

    class Collection:
        async def find_one(self, query, projection=None):
            return rows[0] if query.get("id") == "a" else None

        def find(self, query, projection=None):
            self.active = [row for row in rows if row["recurring_group_id"] == query["recurring_group_id"] and row["status"] != "cancelled"]
            return self

        def sort(self, field, direction):
            self.active.sort(key=lambda row: row[field])
            return self

        async def to_list(self, limit):
            return self.active[:limit]

    async def allowed(*args, **kwargs):
        return None

    monkeypatch.setattr(rentals, "db", SimpleNamespace(rental_bookings=Collection()))
    monkeypatch.setattr(rentals, "require_permission", allowed)
    monkeypatch.setattr(rentals, "resolve_branch_filter", lambda user, branch: "branch")
    result = asyncio.run(rentals.booking_extension_template("a", {"branch_id": "branch"}))
    assert result["last_date"] == "2026-12-15"
    assert result["start_date"] == "2026-12-16"
    assert result["days"] == ["monday", "tuesday"]
    assert result["day_hours"] == {"monday": 13, "tuesday": 16}
    assert result["day_persons"] == {"monday": 7, "tuesday": 5}
