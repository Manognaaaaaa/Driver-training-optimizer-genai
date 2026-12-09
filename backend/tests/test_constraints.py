"""The constraint checker on a small hand-built world, one passing and one failing case per code.

Now is Sun 1 Mar 2026 08:00. Sun 8 Mar is ISO week 10 (rotating drivers on days), Mon 9 and Tue 10 Mar
are week 11 (rotating drivers on nights). Day shift 06:00-14:00, night shift 22:00-06:00.
"""

from __future__ import annotations

import random
from datetime import date, datetime
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select

from app.database import Base
from app.models import (Course, Depot, Driver, DriverAbsence, Enrollment, ResourceBlock, Room, Trainer,
                        TrainerCourse, TrainingSession)
from app.schemas.plan import ALL_CODES
from app.services import constraints as cc

NOW = datetime(2026, 3, 1, 8, 0)


def dt(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 3, day, hour, minute)


@pytest.fixture
def w(db):
    """The world. Returns a namespace of ids."""
    quoz, jebel = Depot(name="Al Quoz"), Depot(name="Jebel Ali")
    db.add_all([quoz, jebel])
    db.flush()
    dd = Course(code="DD", name="Defensive Driving", duration_hours=4, default_capacity=12, is_mandatory=True)
    fe = Course(code="FE", name="Fuel Efficiency", duration_hours=3, default_capacity=12, is_mandatory=False)
    db.add_all([dd, fe])
    db.flush()

    def driver(code: str, shift: str, active: bool = True, depot=quoz) -> Driver:
        d = Driver(employee_code=code, name=f"Driver {code}", nationality="X", shift=shift, depot_id=depot.id,
                   hire_date=date(2020, 1, 1), is_active=active)
        db.add(d)
        return d

    drivers = {k: driver(k.upper(), s, a) for k, s, a in [
        ("day", "day", True), ("day2", "day", True), ("day3", "day", True), ("night", "night", True),
        ("night2", "night", True), ("rot", "rotating", True), ("inactive", "day", False), ("absent", "day", True),
        ("done", "day", True), ("booked", "day", True), ("f1", "day", True), ("f2", "day", True)]}
    t1 = Trainer(name="Trainer One", max_sessions_per_week=5)
    t2 = Trainer(name="Trainer Two", max_sessions_per_week=2)
    t3 = Trainer(name="Trainer Three", max_sessions_per_week=5, is_active=False)
    big = Room(name="Big Room", depot_id=quoz.id, capacity=16)
    small = Room(name="Small Room", depot_id=quoz.id, capacity=8)
    db.add_all([t1, t2, t3, big, small])
    db.flush()
    db.add_all([TrainerCourse(trainer_id=t1.id, course_id=dd.id), TrainerCourse(trainer_id=t1.id, course_id=fe.id),
                TrainerCourse(trainer_id=t2.id, course_id=dd.id), TrainerCourse(trainer_id=t3.id, course_id=dd.id)])

    def session(course, trainer, room, start, end, cap=12, status="scheduled") -> TrainingSession:
        s = TrainingSession(course_id=course.id, trainer_id=trainer.id, room_id=room.id, start=start, end=end,
                            capacity=cap, status=status)
        db.add(s)
        return s

    sessions = {
        "past": session(dd, t1, big, datetime(2026, 2, 15, 14), datetime(2026, 2, 15, 18), status="completed"),
        "a": session(dd, t1, big, dt(8, 14), dt(8, 18)),
        "b": session(dd, t1, big, dt(9, 14), dt(9, 18), cap=2),
        "c": session(dd, t2, small, dt(8, 9), dt(8, 13), cap=8),
        "soon": session(dd, t1, big, dt(2, 14), dt(2, 18)),
        "cancelled": session(dd, t2, small, dt(10, 14), dt(10, 18), status="cancelled"),
        "fe": session(fe, t1, small, dt(9, 9), dt(9, 12), cap=8),
        "fe2": session(fe, t1, small, dt(8, 15), dt(8, 18), cap=8),
        "eve": session(dd, t2, big, dt(8, 18), dt(8, 22), cap=10),
        "d": session(dd, t1, big, dt(10, 14), dt(10, 18)),
    }
    db.flush()

    def enroll(d: str, s: str, status: str = "booked") -> None:
        db.add(Enrollment(driver_id=drivers[d].id, session_id=sessions[s].id, status=status))

    enroll("done", "past", "attended")
    enroll("booked", "a")
    enroll("rot", "a")
    enroll("f1", "b")
    enroll("f2", "b")
    enroll("night", "fe")
    db.add(DriverAbsence(driver_id=drivers["absent"].id, start_date=date(2026, 3, 8), end_date=date(2026, 3, 10),
                         reason="Unwell"))
    # Trainer One is away on the morning of Wed 11 Mar; Small Room is closed all of Thu 12 Mar.
    db.add(ResourceBlock(kind="trainer", trainer_id=t1.id, start_date=date(2026, 3, 11), end_date=date(2026, 3, 11),
                         time_of_day="morning", reason="Sick"))
    db.add(ResourceBlock(kind="room", room_id=small.id, start_date=date(2026, 3, 12), end_date=date(2026, 3, 12),
                         reason="Air conditioning repair"))
    db.commit()
    return SimpleNamespace(dd=dd.id, fe=fe.id, t1=t1.id, t2=t2.id, t3=t3.id, big=big.id, small=small.id,
                           **{k: v.id for k, v in drivers.items()}, **{f"s_{k}": v.id for k, v in sessions.items()})


# ---- plan builders ----------------------------------------------------------------------------

def enroll(driver: int, ref) -> dict:
    return {"type": "enroll_driver", "driver_id": driver, "session_ref": ref}


def move(driver: int, src: int, dst) -> dict:
    return {"type": "move_driver", "driver_id": driver, "from_session_id": src, "to_session_ref": dst}


def add(w, start: datetime, end: datetime, trainer=None, room=None, course=None, cap=8, ref="new:1") -> dict:
    return {"type": "add_session", "temp_ref": ref, "course_id": course or w.dd, "trainer_id": trainer or w.t1,
            "room_id": room or w.small, "start": start.isoformat(), "end": end.isoformat(), "capacity": cap}


def plan(course: int, *actions) -> dict:
    return {"course_id": course, "actions": list(actions)}


def new_session_with(w, *drivers, **kw) -> list[dict]:
    """add_session new:1 on Tue 10 Mar 14:00 (Trainer Two, Small Room), then enroll the drivers."""
    a = add(w, dt(10, 14), dt(10, 18), trainer=w.t2, **kw)
    return [a] + [enroll(d, "new:1") for d in drivers]


# code -> (bad plan, good plan). The bad plan must raise the code, the good plan must not.
CASES = {
    "UNKNOWN_DRIVER": lambda w: (plan(w.dd, enroll(9999, w.s_a)), plan(w.dd, enroll(w.day, w.s_a))),
    "UNKNOWN_SESSION": lambda w: (plan(w.dd, enroll(w.day, 9999)), plan(w.dd, enroll(w.day, w.s_a))),
    "UNKNOWN_TRAINER": lambda w: (plan(w.dd, add(w, dt(10, 9), dt(10, 13), trainer=9999)),
                                  plan(w.dd, add(w, dt(10, 9), dt(10, 13)))),
    "UNKNOWN_ROOM": lambda w: (plan(w.dd, add(w, dt(10, 9), dt(10, 13), room=9999)),
                               plan(w.dd, add(w, dt(10, 9), dt(10, 13)))),
    "UNKNOWN_COURSE": lambda w: (plan(9999, enroll(w.day, w.s_a)), plan(w.dd, enroll(w.day, w.s_a))),
    "INACTIVE_DRIVER": lambda w: (plan(w.dd, enroll(w.inactive, w.s_a)), plan(w.dd, enroll(w.day, w.s_a))),
    "DRIVER_NOT_ELIGIBLE": lambda w: (plan(w.fe, enroll(w.day, w.s_fe)), plan(w.fe, enroll(w.night2, w.s_fe))),
    "DRIVER_ABSENT": lambda w: (plan(w.dd, enroll(w.absent, w.s_a)), plan(w.dd, enroll(w.day, w.s_a))),
    "ALREADY_COMPLETED": lambda w: (plan(w.dd, enroll(w.done, w.s_a)), plan(w.dd, enroll(w.day, w.s_a))),
    "ALREADY_BOOKED_COURSE": lambda w: (plan(w.dd, enroll(w.booked, w.s_d)), plan(w.dd, enroll(w.day, w.s_d))),
    "DRIVER_DOUBLE_BOOKED": lambda w: (plan(w.fe, enroll(w.rot, w.s_fe2)), plan(w.fe, enroll(w.rot, w.s_fe))),
    "MAX_SESSIONS_PER_DAY": lambda w: (plan(w.dd, enroll(w.booked, w.s_eve)), plan(w.dd, enroll(w.booked, w.s_d))),
    "MIN_REST_GAP": lambda w: (plan(w.dd, enroll(w.night, w.s_eve)), plan(w.dd, enroll(w.night2, w.s_eve))),
    "OVER_CAPACITY": lambda w: (plan(w.dd, enroll(w.day, w.s_b)), plan(w.dd, enroll(w.day, w.s_a))),
    "DRIVER_ON_SHIFT": lambda w: (plan(w.dd, enroll(w.day, w.s_c)), plan(w.dd, enroll(w.day, w.s_a))),
    "NIGHT_SHIFT_MORNING": lambda w: (plan(w.dd, enroll(w.night2, w.s_c)), plan(w.dd, enroll(w.night2, w.s_a))),
    "SESSION_NOT_SCHEDULED": lambda w: (plan(w.dd, enroll(w.day, w.s_cancelled)), plan(w.dd, enroll(w.day, w.s_a))),
    "SESSION_IN_PAST": lambda w: (plan(w.dd, enroll(w.day, w.s_past)), plan(w.dd, enroll(w.day, w.s_a))),
    "LEAD_TIME": lambda w: (plan(w.dd, enroll(w.day, w.s_soon)), plan(w.dd, enroll(w.day, w.s_a))),
    "WRONG_COURSE": lambda w: (plan(w.dd, enroll(w.night2, w.s_fe)), plan(w.dd, enroll(w.night2, w.s_a))),
    "MOVE_NOT_BOOKED": lambda w: (plan(w.dd, move(w.day, w.s_a, w.s_d)), plan(w.dd, move(w.booked, w.s_a, w.s_d))),
    "OFF_GRID_SLOT": lambda w: (plan(w.dd, add(w, dt(10, 10), dt(10, 14))), plan(w.dd, add(w, dt(10, 9), dt(10, 13)))),
    "BAD_DURATION": lambda w: (plan(w.dd, add(w, dt(10, 9), dt(10, 12))), plan(w.dd, add(w, dt(10, 9), dt(10, 13)))),
    "TRAINER_INACTIVE": lambda w: (plan(w.dd, add(w, dt(10, 9), dt(10, 13), trainer=w.t3)),
                                   plan(w.dd, add(w, dt(10, 9), dt(10, 13)))),
    "TRAINER_NOT_QUALIFIED": lambda w: (plan(w.fe, add(w, dt(10, 9), dt(10, 12), trainer=w.t2, course=w.fe)),
                                        plan(w.fe, add(w, dt(10, 9), dt(10, 12), trainer=w.t1, course=w.fe))),
    "TRAINER_DOUBLE_BOOKED": lambda w: (plan(w.dd, add(w, dt(8, 14), dt(8, 18))),
                                        plan(w.dd, add(w, dt(10, 9), dt(10, 13)))),
    "TRAINER_WEEKLY_LOAD": lambda w: (plan(w.dd, add(w, dt(5, 14), dt(5, 18), trainer=w.t2)),
                                      plan(w.dd, add(w, dt(10, 9), dt(10, 13), trainer=w.t2))),
    "ROOM_DOUBLE_BOOKED": lambda w: (plan(w.dd, add(w, dt(10, 14), dt(10, 18), trainer=w.t2, room=w.big)),
                                     plan(w.dd, add(w, dt(10, 14), dt(10, 18), trainer=w.t2, room=w.small))),
    "TRAINER_UNAVAILABLE": lambda w: (plan(w.dd, add(w, dt(11, 9), dt(11, 13))),
                                      plan(w.dd, add(w, dt(11, 14), dt(11, 18)))),
    "ROOM_CLOSED": lambda w: (plan(w.dd, add(w, dt(12, 9), dt(12, 13))),
                              plan(w.dd, add(w, dt(12, 9), dt(12, 13), room=w.big))),
    "ROOM_CAPACITY": lambda w: (plan(w.dd, add(w, dt(10, 9), dt(10, 13), cap=12)),
                                plan(w.dd, add(w, dt(10, 9), dt(10, 13), cap=8))),
    "NEW_SESSION_TOO_SMALL": lambda w: (plan(w.dd, *new_session_with(w, w.day, w.day2, w.day3)),
                                        plan(w.dd, *new_session_with(w, w.day, w.day2, w.day3, w.night2))),
    "BAD_TEMP_REF": lambda w: (plan(w.dd, add(w, dt(10, 9), dt(10, 13), ref="session-x")),
                               plan(w.dd, add(w, dt(10, 9), dt(10, 13), ref="new:1"))),
    "TOO_MANY_ACTIONS": lambda w: (plan(w.dd, *[add(w, dt(10, 9), dt(10, 13), ref=f"new:{i}") for i in range(1, 6)]),
                                   plan(w.dd, enroll(w.day, w.s_a))),
    "DUPLICATE_ACTION": lambda w: (plan(w.dd, enroll(w.day, w.s_a), enroll(w.day, w.s_a)),
                                   plan(w.dd, enroll(w.day, w.s_a), enroll(w.day2, w.s_a))),
    "EMPTY_PLAN": lambda w: (plan(w.dd), plan(w.dd, enroll(w.day, w.s_a))),
    "SCHEMA_ERROR": lambda w: ({"course_id": "not a number", "actions": []}, plan(w.dd, enroll(w.day, w.s_a))),
}


def codes(db, raw) -> list[str]:
    return [v.code for v in cc.check_plan(db, raw, NOW).violations]


def test_every_code_has_a_case():
    assert set(CASES) == set(ALL_CODES)


@pytest.mark.parametrize("code", sorted(CASES))
def test_failing_case(db, w, code):
    bad, _ = CASES[code](w)
    found = codes(db, bad)
    assert code in found, found


@pytest.mark.parametrize("code", sorted(CASES))
def test_passing_case(db, w, code):
    _, good = CASES[code](w)
    found = codes(db, good)
    assert code not in found, found


def test_a_clean_plan_is_valid(db, w):
    r = cc.check_plan(db, plan(w.dd, enroll(w.day, w.s_a), move(w.booked, w.s_a, w.s_d)), NOW)
    assert r.is_valid and r.violations == [] and r.summary == {}


def test_violations_carry_category_index_and_entity(db, w):
    r = cc.check_plan(db, plan(w.dd, enroll(w.day, w.s_a), enroll(w.inactive, w.s_a)), NOW)
    (v,) = r.violations
    assert (v.code, v.category, v.action_index, v.entity_type, v.entity_id) == \
        ("INACTIVE_DRIVER", "availability", 1, "driver", w.inactive)
    assert "Driver INACTIVE (INACTIVE)" in v.message
    assert r.summary == {"availability": 1} and not r.is_valid


def test_an_unknown_driver_stops_other_driver_rules(db, w):
    assert codes(db, plan(w.dd, enroll(9999, w.s_c))) == ["UNKNOWN_DRIVER"]


def test_shift_messages_are_plain_english(db, w):
    (v,) = cc.check_plan(db, plan(w.dd, enroll(w.night2, w.s_c)), NOW).violations
    assert v.message == "Driver NIGHT2 (NIGHT2) works nights that week and Defensive Driving on Sun 8 Mar, 09:00 " \
                        "starts before 12:00."


# ---- order and temp refs ------------------------------------------------------------------------

def test_a_move_frees_a_seat_that_a_later_enroll_uses(db, w):
    # session b is full (2 of 2)
    assert cc.check_plan(db, plan(w.dd, move(w.f1, w.s_b, w.s_d), enroll(w.day, w.s_b)), NOW).is_valid
    reversed_order = codes(db, plan(w.dd, enroll(w.day, w.s_b), move(w.f1, w.s_b, w.s_d)))
    assert reversed_order == ["OVER_CAPACITY"]


def test_enroll_into_a_temp_ref_only_after_its_add_session(db, w):
    actions = new_session_with(w, w.day, w.day2, w.day3, w.night2)
    assert cc.check_plan(db, plan(w.dd, *actions), NOW).is_valid
    early = actions[1:2] + actions[:1] + actions[2:]
    found = codes(db, plan(w.dd, *early))
    assert "BAD_TEMP_REF" in found and found.count("BAD_TEMP_REF") == 1
    assert codes(db, plan(w.dd, enroll(w.day, "new:3"))) == ["UNKNOWN_SESSION"]


def test_new_sessions_clash_with_each_other(db, w):
    a1 = add(w, dt(10, 9), dt(10, 13), ref="new:1")
    a2 = add(w, dt(10, 9), dt(10, 13), ref="new:2")
    found = codes(db, plan(w.dd, a1, a2))
    assert "TRAINER_DOUBLE_BOOKED" in found and "ROOM_DOUBLE_BOOKED" in found


def test_a_temp_ref_created_twice(db, w):
    a = add(w, dt(10, 9), dt(10, 13))
    b = add(w, dt(10, 18), dt(10, 22))
    assert "BAD_TEMP_REF" in codes(db, plan(w.dd, a, b))


# ---- read-only ------------------------------------------------------------------------------------

def _row_counts(db) -> dict[str, int]:
    return {t.name: db.scalar(select(func.count()).select_from(t)) for t in Base.metadata.sorted_tables}


def test_the_checker_never_writes(db, w):
    before = _row_counts(db)
    for code in CASES:
        for raw in CASES[code](w):
            cc.check_plan(db, raw, NOW)
    assert not db.new and not db.dirty and not db.deleted
    db.commit()
    assert _row_counts(db) == before


# ---- solver helpers agree with check_plan ---------------------------------------------------------

def test_helpers_agree_with_check_plan_on_the_seeded_year():
    from app.simulator.clock import get_sim_now
    from app.simulator.engine import advance
    from app.simulator.report import memory_session
    from app.simulator.seed import seed_database

    db = memory_session()
    seed_database(db, 42)
    advance(db, 30)
    now = get_sim_now(db)
    driver_ids = db.scalars(select(Driver.id)).all()
    future = db.execute(select(TrainingSession.id, TrainingSession.course_id).where(
        TrainingSession.start > now)).all()
    rng = random.Random(5)
    pairs = [(rng.choice(driver_ids), rng.choice(future)) for _ in range(200)]
    snap = cc.load_context(db, now, driver_ids={d for d, _ in pairs}, session_ids={s for _, (s, _) in pairs})
    valid = 0
    for driver_id, (session_id, course_id) in pairs:
        helper = [v.code for v in cc.driver_can_book(snap, driver_id, session_id, course_id, index=0)]
        full = cc.check_plan(db, plan(course_id, enroll(driver_id, session_id)), now)
        assert helper == [v.code for v in full.violations], (driver_id, session_id)
        assert (helper == []) == full.is_valid
        valid += full.is_valid
    # the sample has both outcomes, so the comparison means something
    assert 0 < valid < 200
    db.close()


def test_trainer_and_room_helpers(db, w):
    snap = cc.load_context(db, NOW, trainer_ids={w.t1, w.t2}, room_ids={w.big}, weeks={date(2026, 3, 2)})
    slot = cc.Slot(w.dd, dt(8, 14), dt(8, 18))
    assert [v.code for v in cc.trainer_can_run(snap, w.t1, slot)] == ["TRAINER_DOUBLE_BOOKED"]
    assert [v.code for v in cc.trainer_can_run(snap, w.t2, slot)] == ["TRAINER_WEEKLY_LOAD"]
    assert [v.code for v in cc.room_can_host(snap, w.big, slot, 20)] == ["ROOM_DOUBLE_BOOKED", "ROOM_CAPACITY"]
    assert [v.code for v in cc.trainer_can_run(snap, 9999, slot)] == ["UNKNOWN_TRAINER"]


def test_move_allowed_matches_check_plan_and_leaves_the_snapshot_alone(db, w):
    snap = cc.load_context(db, NOW, driver_ids={w.booked, w.day, w.f1}, session_ids={w.s_a, w.s_b, w.s_d, w.s_c})
    seats_before = {k: set(v) for k, v in snap.seats.items()}
    for driver, src, dst in [(w.booked, w.s_a, w.s_d), (w.day, w.s_a, w.s_d), (w.f1, w.s_b, w.s_c),
                             (w.booked, w.s_a, w.s_b)]:
        helper = [v.code for v in cc.move_allowed(snap, driver, src, dst, w.dd, index=0)]
        full = [v.code for v in cc.check_plan(db, plan(w.dd, move(driver, src, dst)), NOW).violations]
        assert helper == full, (driver, src, dst)
    assert {k: set(v) for k, v in snap.seats.items()} == seats_before
    assert snap.drivers[w.booked].bookings[w.s_a] == "booked"
