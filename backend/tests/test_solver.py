"""The CP-SAT solver and greedy on a small hand-built world.

Now is Sun 1 Mar 2026 08:00. Defensive Driving has a target of 100 and nothing done yet:
- S14: Sun 8 Mar 14:00, 6 seats, 2 booked (fits day drivers)
- S09: Mon 9 Mar 09:00, 6 seats, 3 day drivers booked: it clashes with their shift, so they are movable
History (Customer Service, February) teaches the show-up model that clashing bookings mostly no-show.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime

import pytest
from sqlalchemy import select

from app.llm.schemas import Caps, StrategySpec, Weights
from app.models import (Alert, Course, Depot, Driver, Enrollment, Room, Trainer, TrainerCourse, TrainingSession,
                        TrainingTarget)
from app.schemas.plan import AddSession, EnrollDriver, MoveDriver
from app.services import constraints as cc
from app.services.ranking import score_plan
from app.solver.cp_model import solve
from app.solver.showup import fit_label

NOW = datetime(2026, 3, 1, 8, 0)


@pytest.fixture
def world(db):
    a, b = Depot(name="Al Quoz"), Depot(name="Jebel Ali")
    db.add_all([a, b])
    db.flush()
    dd = Course(code="DD", name="Defensive Driving", duration_hours=4, default_capacity=12, is_mandatory=True)
    cs = Course(code="CS", name="Customer Service", duration_hours=3, default_capacity=14, is_mandatory=False)
    db.add_all([dd, cs])
    db.flush()
    db.add_all([TrainingTarget(course_id=dd.id, year=2026, target_completions=100),
                TrainingTarget(course_id=cs.id, year=2026, target_completions=50)])
    drivers = {}
    for name, shift, depot, n in [("day", "day", a, 10), ("night", "night", b, 6), ("rot", "rotating", a, 4),
                                  ("hist", "day", b, 6)]:
        for i in range(1, n + 1):
            d = Driver(employee_code=f"{name}{i}", name=f"{name} {i}", nationality="X", shift=shift,
                       depot_id=depot.id, hire_date=date(2020, 1, 1))
            db.add(d)
            drivers[f"{name}{i}"] = d
    t1 = Trainer(name="Trainer One", max_sessions_per_week=5)
    t2 = Trainer(name="Trainer Two", max_sessions_per_week=1)
    r1 = Room(name="Room A", depot_id=a.id, capacity=8)
    r2 = Room(name="Room B", depot_id=b.id, capacity=16)
    db.add_all([t1, t2, r1, r2])
    db.flush()
    db.add_all([TrainerCourse(trainer_id=t1.id, course_id=dd.id), TrainerCourse(trainer_id=t1.id, course_id=cs.id),
                TrainerCourse(trainer_id=t2.id, course_id=dd.id)])

    def session(course, start, end, trainer, room, cap, status="scheduled"):
        s = TrainingSession(course_id=course.id, trainer_id=trainer.id, room_id=room.id, start=start, end=end,
                            capacity=cap, status=status)
        db.add(s)
        return s

    past_clash = session(cs, datetime(2026, 2, 15, 9), datetime(2026, 2, 15, 12), t1, r1, 8, "completed")
    past_fit = session(cs, datetime(2026, 2, 15, 14), datetime(2026, 2, 15, 17), t1, r2, 8, "completed")
    s14 = session(dd, datetime(2026, 3, 8, 14), datetime(2026, 3, 8, 18), t1, r1, 6)
    s09 = session(dd, datetime(2026, 3, 9, 9), datetime(2026, 3, 9, 13), t1, r2, 6)
    db.flush()
    for i in range(1, 7):
        h = drivers[f"hist{i}"].id
        db.add(Enrollment(driver_id=h, session_id=past_clash.id, status="attended" if i == 1 else "no_show"))
        db.add(Enrollment(driver_id=h, session_id=past_fit.id, status="attended"))
    for k in ("day1", "day2"):
        db.add(Enrollment(driver_id=drivers[k].id, session_id=s14.id, status="booked"))
    for k in ("day3", "day4", "day5"):
        db.add(Enrollment(driver_id=drivers[k].id, session_id=s09.id, status="booked"))
    alert = Alert(course_id=dd.id, status="open", risk_level="high", shortfall_type="capacity_gap", details={},
                  opened_at=NOW, updated_at=NOW)
    db.add(alert)
    db.commit()
    return {"alert": alert, "dd": dd, "t2": t2.id, "s14": s14.id, "s09": s09.id,
            "drivers": {k: v.id for k, v in drivers.items()}}


def spec(levers, *, new=4, moves=1, share=1.0, shift="any", priority=None, **weights) -> StrategySpec:
    w = {"gap_closed": 1.0, "p_hit": 0.0, "changes": 0.0, "trainer_load": 0.0, "fairness": 0.0, **weights}
    return StrategySpec(name="test", levers=levers, priority=priority or [], target_shift=shift, weights=Weights(**w),
                        caps=Caps(max_new_sessions=new, max_moves_per_driver=moves, max_group_share=share))


ALL = ["fill_free_seats", "move_to_fitting_shift_slot", "add_sessions", "use_evening_slots"]


def kinds(plan) -> Counter:
    return Counter(type(a).__name__ for a in plan.actions)


def final_state(db, plan) -> cc.Snapshot:
    snap = cc.load_snapshot(db, plan, NOW)
    assert cc.evaluate(snap, plan) == []
    return snap


def test_gap_spec_uses_every_lever_and_passes_the_checker(db, world):
    r = solve(db, world["alert"], spec(ALL), seed=1, now=NOW)
    assert r.status == "ok" and r.check.is_valid, r.check.violations
    k = kinds(r.plan)
    assert k["AddSession"] >= 1 and k["MoveDriver"] >= 1 and k["EnrollDriver"] >= 4
    # only the clashing S09 bookings are worth moving (S14 already fits its drivers)
    assert {a.from_session_id for a in r.plan.actions if isinstance(a, MoveDriver)} == {world["s09"]}
    # 26 drivers are left, so the gain stops at the pool ceiling: further moves add nothing
    from app.solver.candidates import build_candidates
    shortfall = build_candidates(db, world["alert"], NOW).baseline.shortfall
    assert r.scores["expected_gain"] == pytest.approx(shortfall, abs=0.01)
    assert r.scores["p_hit_after"] >= r.scores["p_hit_before"]


def test_capacity_shift_rest_and_trainer_load_hold(db, world):
    r = solve(db, world["alert"], spec(ALL), seed=1, now=NOW)
    snap = final_state(db, r.plan)
    for ref, seats in snap.seats.items():
        s = snap.sessions[ref]
        if s.status == "scheduled" and s.course_id == world["dd"].id:
            assert len(seats) <= s.capacity
    for a in r.plan.actions:
        if isinstance(a, (EnrollDriver, MoveDriver)):
            ref = a.session_ref if isinstance(a, EnrollDriver) else a.to_session_ref
            s = snap.sessions[ref]
            assert fit_label(snap.drivers[a.driver_id].shift, s.start, s.end) == "fit"
    adds = [a for a in r.plan.actions if isinstance(a, AddSession)]
    per_week = Counter((a.trainer_id, cc.week_start(a.start.date())) for a in adds)
    assert per_week.get((world["t2"], cc.week_start(adds[0].start.date())), 0) <= 1
    for a in adds:
        assert sum(1 for b in r.plan.actions if getattr(b, "session_ref", getattr(b, "to_session_ref", None))
                   == a.temp_ref) >= 4


def test_levers_switched_off(db, world):
    no_moves = solve(db, world["alert"], spec(["fill_free_seats", "add_sessions"]), seed=1, now=NOW)
    assert kinds(no_moves.plan)["MoveDriver"] == 0 and no_moves.check.is_valid
    no_new = solve(db, world["alert"], spec(["fill_free_seats", "move_to_fitting_shift_slot"]), seed=1, now=NOW)
    assert kinds(no_new.plan)["AddSession"] == 0
    capped = solve(db, world["alert"], spec(ALL, new=0), seed=1, now=NOW)
    assert kinds(capped.plan)["AddSession"] == 0
    no_move_cap = solve(db, world["alert"], spec(ALL, moves=0), seed=1, now=NOW)
    assert kinds(no_move_cap.plan)["MoveDriver"] == 0
    one = solve(db, world["alert"], spec(ALL, new=1), seed=1, now=NOW)
    assert kinds(one.plan)["AddSession"] <= 1 and one.check.is_valid


def test_evening_slots_only_with_the_lever(db, world):
    day_only = solve(db, world["alert"], spec(["add_sessions"]), seed=1, now=NOW)
    assert all(a.start.hour < 18 for a in day_only.plan.actions if isinstance(a, AddSession))


def test_target_shift_limits_enrolls(db, world):
    r = solve(db, world["alert"], spec(ALL, shift="night"), seed=1, now=NOW)
    assert r.check.is_valid
    shifts = {world["drivers"][k]: k.rstrip("0123456789") for k in world["drivers"]}
    assert {shifts[a.driver_id] for a in r.plan.actions if isinstance(a, EnrollDriver)} <= {"night"}


def test_group_share_cap(db, world):
    r = solve(db, world["alert"], spec(ALL, share=0.5), seed=1, now=NOW)
    s = r.scores
    total = s["n_moves"] + s["n_enrolls"]
    assert r.check.is_valid
    if total >= 5:
        for group in (*s["changes_by_shift"].values(), *s["changes_by_depot"].values()):
            assert group <= 0.5 * total + 1e-9


def test_same_seed_same_plan(db, world):
    a = solve(db, world["alert"], spec(ALL, p_hit=0.3, fairness=0.2), seed=7, now=NOW)
    b = solve(db, world["alert"], spec(ALL, p_hit=0.3, fairness=0.2), seed=7, now=NOW)
    assert a.plan == b.plan


def test_solver_gain_matches_independent_scores(db, world):
    for s in (spec(ALL), spec(["fill_free_seats", "add_sessions"], changes=0.3), spec(ALL, shift="night")):
        r = solve(db, world["alert"], s, seed=1, now=NOW)
        assert abs(r.solver_gain - score_plan(db, world["alert"], r.plan, NOW).expected_gain) <= 0.05


def test_changes_weight_reduces_moves(db, world):
    free = solve(db, world["alert"], spec(ALL), seed=1, now=NOW)
    costly = solve(db, world["alert"], spec(ALL, gap_closed=0.01, changes=1.0), seed=1, now=NOW)
    assert kinds(costly.plan)["MoveDriver"] <= kinds(free.plan)["MoveDriver"]


def test_the_solver_writes_nothing(db, world):
    from sqlalchemy import func

    from app.database import Base
    before = {t.name: db.scalar(select(func.count()).select_from(t)) for t in Base.metadata.sorted_tables}
    solve(db, world["alert"], spec(ALL), seed=1, now=NOW)
    assert not db.new and not db.dirty and not db.deleted
    db.commit()
    assert {t.name: db.scalar(select(func.count()).select_from(t)) for t in Base.metadata.sorted_tables} == before


def test_greedy_is_valid_and_simple(db, world):
    from app.solver.greedy import greedy
    g = greedy(db, world["alert"], now=NOW)
    assert g.status == "ok" and g.check.is_valid, g.check.violations
    k = kinds(g.plan)
    assert k["MoveDriver"] == 0 and k["AddSession"] <= 2 and k["EnrollDriver"] >= 4
    final_state(db, g.plan)
    assert abs(g.solver_gain - score_plan(db, world["alert"], g.plan, NOW).expected_gain) <= 0.05
    assert greedy(db, world["alert"], now=NOW).plan == g.plan


def test_solver_beats_or_matches_greedy(db, world):
    from app.solver.greedy import greedy
    from app.solver.specs import GAP_FOCUS
    s = solve(db, world["alert"], GAP_FOCUS, seed=1, now=NOW)
    g = greedy(db, world["alert"], now=NOW)
    assert s.scores["expected_gain"] >= g.scores["expected_gain"] - 1e-6
