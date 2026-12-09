"""Sessions, bookings and the calendar through the API. Sim now is Thu 1 Jan 2026 00:00 (seed 42).

Each test makes its own trainer and room, so slots are free whatever the seed calendar holds."""

import pytest
from sqlalchemy import select

from datetime import date

from app.models import AuditLog, Driver, Enrollment, ResourceBlock

SUN = "2026-01-11"   # Sunday
MON = "2026-01-12"   # Monday, same ISO week as Tue 13 Jan
FRI = "2026-01-09"   # Friday, off the grid


@pytest.fixture
def api(client, db):
    from app.simulator.seed import seed_database
    seed_database(db, 42)
    return client


@pytest.fixture
def setup(api):
    depots = {d["name"]: d["id"] for d in api.get("/api/depots").json()}
    courses = {c["code"]: c for c in api.get("/api/courses").json()["items"]}

    def trainer(codes=("DD",), weekly=5, name="T"):
        body = {"name": name, "max_sessions_per_week": weekly, "course_ids": [courses[c]["id"] for c in codes]}
        return api.post("/api/trainers", json=body).json()["id"]

    def room(name, capacity=16):
        return api.post("/api/rooms", json={"name": name, "depot_id": depots["Al Quoz"], "capacity": capacity}).json()["id"]

    return {"depots": depots, "courses": courses, "trainer": trainer, "room": room}


def new_session(api, course_id, trainer_id, room_id, start, **extra):
    return api.post("/api/sessions", json={"course_id": course_id, "trainer_id": trainer_id, "room_id": room_id,
                                           "start": start, **extra})


def code(r):
    assert r.status_code == 409, r.text
    return r.json()["code"]


def free_driver(db, day):
    """An active driver with no booking on `day`."""
    booked = set(db.scalars(select(Enrollment.driver_id)))
    return next(d for d in db.scalars(select(Driver).where(Driver.is_active.is_(True)).order_by(Driver.id))
                if d.id not in booked)


# ---- sessions -----------------------------------------------------------------------------------

def test_create_session_happy_path(api, db, setup):
    dd = setup["courses"]["DD"]
    r = new_session(api, dd["id"], setup["trainer"](), setup["room"]("R1"), f"{SUN}T09:00:00")
    assert r.status_code == 201, r.text
    s = r.json()
    assert s["source"] == "manual" and s["status"] == "scheduled"
    assert s["end"] == f"{SUN}T13:00:00"  # Defensive Driving is 4 hours
    assert s["capacity"] == dd["default_capacity"] and s["booked"] == 0 and s["fill_rate"] == 0
    row = db.scalars(select(AuditLog).where(AuditLog.action == "session_created")).one()
    assert row.actor == "trainer" and row.entity_id == s["id"]


@pytest.mark.parametrize("start", [f"{FRI}T09:00:00", f"{SUN}T10:00:00", f"{SUN}T09:30:00"])
def test_off_grid_slot(api, setup, start):
    r = new_session(api, setup["courses"]["DD"]["id"], setup["trainer"](), setup["room"]("R1"), start)
    assert code(r) == "off_grid_slot"
    assert "Sunday to Thursday" in r.json()["detail"]


def test_lead_time(api, setup):
    r = new_session(api, setup["courses"]["DD"]["id"], setup["trainer"](), setup["room"]("R1"), "2026-01-01T14:00:00")
    assert code(r) == "lead_time"


def test_unqualified_trainer(api, setup):
    r = new_session(api, setup["courses"]["FA"]["id"], setup["trainer"](("DD",)), setup["room"]("R1"), f"{SUN}T09:00:00")
    assert code(r) == "trainer_not_qualified"


def test_trainer_double_booking(api, setup):
    t, dd = setup["trainer"](), setup["courses"]["DD"]["id"]
    assert new_session(api, dd, t, setup["room"]("R1"), f"{SUN}T09:00:00").status_code == 201
    r = new_session(api, dd, t, setup["room"]("R2"), f"{SUN}T09:00:00")
    assert code(r) == "trainer_busy"


def test_room_double_booking(api, setup):
    room, dd = setup["room"]("R1"), setup["courses"]["DD"]["id"]
    assert new_session(api, dd, setup["trainer"](name="A"), room, f"{SUN}T09:00:00").status_code == 201
    r = new_session(api, dd, setup["trainer"](name="B"), room, f"{SUN}T09:00:00")
    assert code(r) == "room_busy"


def test_blocked_trainer_and_room(api, db, setup):
    """A Phase 8 block: the trainer is away on the morning of Sun 11 Jan, the room is closed all day Mon 12 Jan."""
    dd, t, room = setup["courses"]["DD"]["id"], setup["trainer"](), setup["room"]("R1")
    db.add(ResourceBlock(kind="trainer", trainer_id=t, start_date=date(2026, 1, 11), end_date=date(2026, 1, 11),
                         time_of_day="morning"))
    db.add(ResourceBlock(kind="room", room_id=room, start_date=date(2026, 1, 12), end_date=date(2026, 1, 12)))
    db.commit()
    assert code(new_session(api, dd, t, room, f"{SUN}T09:00:00")) == "trainer_away"
    assert new_session(api, dd, t, room, f"{SUN}T14:00:00").status_code == 201
    assert code(new_session(api, dd, t, room, f"{MON}T18:00:00")) == "room_closed"


def test_room_too_small(api, setup):
    r = new_session(api, setup["courses"]["DD"]["id"], setup["trainer"](), setup["room"]("Small", 8),
                    f"{SUN}T09:00:00", capacity=12)
    assert code(r) == "room_too_small"


def test_trainer_weekly_limit(api, setup):
    t, dd = setup["trainer"](weekly=1), setup["courses"]["DD"]["id"]
    assert new_session(api, dd, t, setup["room"]("R1"), f"{MON}T09:00:00").status_code == 201
    r = new_session(api, dd, t, setup["room"]("R2"), "2026-01-13T09:00:00")
    assert code(r) == "trainer_weekly_limit"


def test_update_and_cancel_session(api, db, setup):
    dd, room = setup["courses"]["DD"]["id"], setup["room"]("R1")
    first = new_session(api, dd, setup["trainer"](name="A"), room, f"{SUN}T09:00:00").json()
    second = new_session(api, dd, setup["trainer"](name="B"), setup["room"]("R2"), f"{SUN}T14:00:00").json()

    r = api.patch(f"/api/sessions/{second['id']}", json={"start": f"{MON}T14:00:00"})
    assert r.status_code == 200 and r.json()["end"] == f"{MON}T18:00:00"
    assert code(api.patch(f"/api/sessions/{second['id']}", json={"room_id": room, "start": f"{SUN}T09:00:00"})) == "room_busy"
    # editing a session must not clash with itself
    assert api.patch(f"/api/sessions/{first['id']}", json={"capacity": 10}).status_code == 200

    driver = free_driver(db, SUN)
    booking = api.post("/api/enrollments", json={"driver_id": driver.id, "session_id": first["id"]}).json()
    r = api.delete(f"/api/sessions/{first['id']}")
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    db.expire_all()
    assert db.get(Enrollment, booking["id"]).status == "cancelled"
    assert code(api.patch(f"/api/sessions/{first['id']}", json={"capacity": 5})) == "session_locked"
    actions = set(db.scalars(select(AuditLog.action).where(AuditLog.actor == "trainer")))
    assert {"session_created", "session_updated", "session_cancelled", "enrollment_created"} <= actions


def test_session_list_filters_and_detail(api, setup):
    dd = setup["courses"]["DD"]["id"]
    page = api.get(f"/api/sessions?course_id={dd}&limit=5").json()
    assert page["total"] >= 40 and all(s["course_id"] == dd for s in page["items"])
    jan = api.get("/api/sessions?start=2026-01-01T00:00:00&end=2026-01-08T00:00:00&limit=200").json()
    assert all("2026-01-01" <= s["start"] < "2026-01-08" for s in jan["items"])
    detail = api.get(f"/api/sessions/{jan['items'][0]['id']}").json()
    assert detail["booked"] == len([r for r in detail["roster"] if r["status"] != "cancelled"])


# ---- bookings -----------------------------------------------------------------------------------

def test_booking_checks(api, db, setup):
    dd = setup["courses"]["DD"]["id"]
    s = new_session(api, dd, setup["trainer"](), setup["room"]("R1"), f"{SUN}T09:00:00", capacity=1).json()
    other = new_session(api, setup["courses"]["CS"]["id"], setup["trainer"](("CS",), name="C"),
                        setup["room"]("R2"), f"{SUN}T14:00:00").json()
    driver = free_driver(db, SUN)

    r = api.post("/api/enrollments", json={"driver_id": driver.id, "session_id": s["id"]})
    assert r.status_code == 201 and r.json()["status"] == "booked"
    assert code(api.post("/api/enrollments", json={"driver_id": driver.id, "session_id": s["id"]})) == "already_booked"
    assert code(api.post("/api/enrollments", json={"driver_id": driver.id, "session_id": other["id"]})) == "driver_busy_that_day"

    second = db.scalars(select(Driver).where(Driver.is_active.is_(True), Driver.id != driver.id)
                        .order_by(Driver.id.desc())).first()
    assert code(api.post("/api/enrollments", json={"driver_id": second.id, "session_id": s["id"]})) == "session_full"

    api.post(f"/api/drivers/{second.id}/absences", json={"start_date": SUN, "end_date": SUN, "reason": "Leave"})
    assert code(api.post("/api/enrollments", json={"driver_id": second.id, "session_id": other["id"]})) == "driver_absent"

    # cancel and book again (reuses the same row)
    booking = r.json()["id"]
    assert api.patch(f"/api/enrollments/{booking}", json={"status": "cancelled"}).json()["status"] == "cancelled"
    again = api.post("/api/enrollments", json={"driver_id": driver.id, "session_id": s["id"]})
    assert again.status_code == 201 and again.json()["id"] == booking
    listed = api.get(f"/api/enrollments?session_id={s['id']}").json()
    assert listed["total"] == 1


def test_inactive_driver_cannot_be_booked(api, db, setup):
    s = new_session(api, setup["courses"]["DD"]["id"], setup["trainer"](), setup["room"]("R1"), f"{SUN}T09:00:00").json()
    driver = free_driver(db, SUN)
    api.patch(f"/api/drivers/{driver.id}", json={"is_active": False})
    assert code(api.post("/api/enrollments", json={"driver_id": driver.id, "session_id": s["id"]})) == "driver_inactive"


# ---- calendar -----------------------------------------------------------------------------------

def test_calendar_fill_rate_and_filters(api, db, setup):
    rng = "start=2026-01-04T00:00:00&end=2026-01-11T00:00:00"
    events = api.get(f"/api/calendar?{rng}").json()
    assert events
    for e in events:
        assert e["fill_rate"] == pytest.approx(e["booked"] / e["capacity"], abs=1e-4)
        assert "2026-01-04" <= e["start"] < "2026-01-11"
    booked_any = [e for e in events if e["booked"] > 0]
    assert booked_any

    dd = setup["courses"]["DD"]["id"]
    assert all(e["course_id"] == dd for e in api.get(f"/api/calendar?{rng}&course_id={dd}").json())
    jebel = setup["depots"]["Jebel Ali"]
    only = api.get(f"/api/calendar?{rng}&depot_id={jebel}").json()
    assert only and all(e["depot_name"] == "Jebel Ali" for e in only)

    bad = api.get("/api/calendar?start=2026-02-01T00:00:00&end=2026-01-01T00:00:00")
    assert bad.status_code == 422 and bad.json()["code"] == "bad_range"


def test_list_sessions_filtered_by_ids(api, setup):
    dd, room = setup["courses"]["DD"]["id"], setup["room"]("R1")
    first = new_session(api, dd, setup["trainer"](name="A"), room, f"{SUN}T09:00:00").json()
    new_session(api, dd, setup["trainer"](name="B"), setup["room"]("R2"), f"{SUN}T14:00:00")
    r = api.get("/api/sessions", params={"ids": str(first["id"])})
    assert r.status_code == 200 and [s["id"] for s in r.json()["items"]] == [first["id"]]
    assert api.get("/api/sessions", params={"ids": "1,x"}).status_code == 422
