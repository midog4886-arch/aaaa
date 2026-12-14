import asyncio
from types import SimpleNamespace

from routes import rentals


class _Rows:
    def __init__(self, rows):
        self.rows = rows

    def find(self, query, projection=None):
        return self

    async def to_list(self, limit):
        return self.rows[:limit]


def test_length_lanes_can_share_an_hour_but_width_cannot(monkeypatch):
    monkeypatch.setattr(rentals, "db", SimpleNamespace(
        rental_bookings=_Rows([{
            "start_hour": 17, "duration_hours": 1, "lane_number": 1,
            "orientation": "length", "coach_name": "A",
        }]),
        rental_lane_slots=_Rows([]),
        levels=_Rows([]),
    ))
    check = lambda lane, direction: asyncio.run(rentals._find_conflicts("branch", "2026-12-14", 17, 1, lane, direction))
    assert check(2, "length") == []
    assert len(check(1, "length")) == 1
    assert len(check(2, "width")) == 1


def test_legacy_booking_blocks_all_lanes(monkeypatch):
    monkeypatch.setattr(rentals, "db", SimpleNamespace(
        rental_bookings=_Rows([{"start_hour": 17, "duration_hours": 1}]),
        rental_lane_slots=_Rows([]),
        levels=_Rows([]),
    ))
    assert asyncio.run(rentals._find_conflicts("branch", "2026-12-14", 17, 1, 5, "length"))


def test_width_booking_only_blocks_selected_crossed_lanes(monkeypatch):
    monkeypatch.setattr(rentals, "db", SimpleNamespace(
        rental_bookings=_Rows([{
            "start_hour": 17, "duration_hours": 1, "lane_number": 1,
            "orientation": "width", "lane_numbers": [1, 2],
        }]),
        rental_lane_slots=_Rows([]),
        levels=_Rows([]),
    ))
    assert asyncio.run(rentals._find_conflicts("branch", "2026-12-14", 17, 1, 2, "length"))
    assert not asyncio.run(rentals._find_conflicts("branch", "2026-12-14", 17, 1, 3, "length"))


def test_configured_lane_hours_reject_unselected_start(monkeypatch):
    monkeypatch.setattr(rentals, "db", SimpleNamespace(
        rental_bookings=_Rows([]),
        rental_lane_slots=_Rows([{"lane_number": 2, "hours": [9, 17]}]),
        levels=_Rows([]),
    ))
    conflicts = asyncio.run(rentals._find_conflicts("branch", "2026-12-14", 18, 1, 2, "length"))
    assert any(item["type"] == "lane_hours" for item in conflicts)


def test_override_only_skips_academy_level_conflicts():
    conflicts = [{"type": "level"}, {"type": "rental"}, {"type": "lane_hours"}]
    assert rentals._blocking_conflicts(conflicts, False) == conflicts
    assert rentals._blocking_conflicts(conflicts, True) == conflicts[1:]


def test_recurring_dates_include_only_selected_weekdays():
    data = rentals.BookingCreate(
        coach_id="coach", recurring=True, start_date="2026-12-12", end_date="2026-12-19",
        days=["saturday"], start_hour=17, lane_number=1, duration_hours=1, hourly_rate=100,
    )
    assert rentals._booking_dates(data) == ["2026-12-12", "2026-12-19"]


def test_recurring_preview_uses_each_weekdays_time(monkeypatch):
    calls = []

    async def record(branch, date, hour, duration, lane, orientation, crossed):
        calls.append((date, hour, duration, lane))
        return []

    monkeypatch.setattr(rentals, "_find_conflicts", record)
    data = rentals.BookingCreate(
        coach_id="coach", recurring=True, start_date="2026-12-12", end_date="2026-12-13",
        days=["saturday", "sunday"], start_hour=17, lane_number=1,
        day_hours={"sunday": 9}, day_durations={"sunday": 2}, hourly_rate=100,
    )
    asyncio.run(rentals._preview_conflicts(data, "branch", rentals._booking_dates(data)))
    assert calls == [("2026-12-12", 17, 1, 1), ("2026-12-13", 9, 2, 1)]
