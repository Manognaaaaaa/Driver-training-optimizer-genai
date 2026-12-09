"""Phase 12 fairness: burden per driver, group shares and the disparity flag, on hand-made data."""

from __future__ import annotations

from datetime import date, datetime

from app.services.fairness import FLAG_RATIO, DriverInfo, group_table, is_rest_day, plan_burden, preferred_hour

# 2026-03-01 is a Sunday in ISO week 9 (odd): a rotating driver works nights that week.
SUN = datetime(2026, 3, 1)
DRIVERS = {
    1: DriverInfo(1, "day", "Al Quoz", "A"),
    2: DriverInfo(2, "night", "Al Quoz", "B"),
    3: DriverInfo(3, "rotating", "Jebel Ali", "A"),
    4: DriverInfo(4, "day", "Jebel Ali", "B"),
}


def test_preferred_slot_and_rest_day():
    d = SUN.date()
    assert preferred_hour("day", d) == 14 and preferred_hour("night", d) == 18
    assert preferred_hour("rotating", d) == 18                       # night week
    assert preferred_hour("rotating", date(2026, 3, 8)) == 14        # week 10: day week
    assert not is_rest_day("day", d) and is_rest_day("night", d)
    assert is_rest_day("rotating", date(2026, 3, 2))                 # came off a night shift on Monday morning


def test_plan_burden_counts_moves_off_slot_and_rest_days():
    actions = [
        {"type": "add_session", "temp_ref": "new1", "start": SUN.replace(hour=18).isoformat()},
        {"type": "enroll_driver", "driver_id": 1, "session_ref": 10},          # day driver, 14:00: no burden
        {"type": "enroll_driver", "driver_id": 4, "session_ref": "new1"},      # day driver at 18:00: off slot
        {"type": "enroll_driver", "driver_id": 2, "session_ref": "new1"},      # night driver at 18:00: rest day
        {"type": "move_driver", "driver_id": 3, "from_session_id": 11, "to_session_ref": 10},  # move, 14:00 in a
    ]                                                                          # night week: off slot + rest day
    b = plan_burden(actions, DRIVERS, {10: SUN.replace(hour=14), 11: SUN.replace(hour=9)})
    assert 1 not in b or b[1].total == 0
    assert (b[4].moves, b[4].off_slot, b[4].rest_day) == (0, 1, 0)
    assert (b[2].moves, b[2].off_slot, b[2].rest_day) == (0, 0, 1)
    assert (b[3].moves, b[3].off_slot, b[3].rest_day) == (1, 1, 1)


def test_group_table_shares_ratio_and_flag():
    rows = {r["group"]: r for r in group_table({"day": 2, "night": 6}, {"day": 60, "night": 30, "rotating": 10})}
    # night: 75% of the burden from 30% of the pool
    assert rows["night"]["burden_share"] == 0.75 and rows["night"]["pool_share"] == 0.3
    assert rows["night"]["ratio"] == 2.5 and rows["night"]["flag"]
    assert rows["day"]["ratio"] == round(0.25 / 0.6, 4) and not rows["day"]["flag"]
    assert rows["rotating"]["ratio"] == 0 and not rows["rotating"]["flag"]
    assert FLAG_RATIO == 1.25
    edge = {r["group"]: r for r in group_table({"a": 5, "b": 5}, {"a": 40, "b": 60})}
    assert edge["a"]["ratio"] == 1.25 and not edge["a"]["flag"]           # exactly 1.25 is not above


def test_no_burden_gives_no_ratios():
    rows = group_table({}, {"day": 10, "night": 5})
    assert all(r["ratio"] is None and not r["flag"] for r in rows)


def test_summary_api_on_an_empty_database(client):
    assert client.post("/api/sim/reset", json={"seed": 42}).status_code == 200
    s = client.get("/api/fairness/summary", params={"scope": "proposed"}).json()
    assert s["n_plans"] == 0 and s["flagged"] == [] and set(s["groups"]) == {"shift", "depot", "nationality"}
    assert client.get("/api/fairness/summary", params={"scope": "bad"}).status_code == 422
