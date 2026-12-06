"""The solver on real seeded data at week 20, plus the /api/solver/try route.

- 50 random (alert, spec) solves on seed 42: every non-empty plan passes the checker, every solve is
  within the time limit (plus a small allowance for building the model).
- With the gap spec, the solver's gain is at least greedy's on at least 80% of alerts (seeds 42, 1, 2).
"""

from __future__ import annotations

import random

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import Base
from app.llm.schemas import LEVERS, PRIORITIES, Caps, StrategySpec, Weights
from app.models import Alert, Course
from app.simulator.clock import get_sim_now
from app.solver.candidates import build_candidates
from app.solver.cp_model import solve
from app.solver.greedy import greedy
from app.solver.showup import build_showup
from app.solver.specs import GAP_FOCUS
from scripts.solver_eval import active_alerts, build_world

ALLOWANCE = 1.5      # seconds for building the model on top of the CP-SAT limit


def random_spec(rng: random.Random, i: int) -> StrategySpec:
    levers = rng.sample(list(LEVERS), rng.randint(1, len(LEVERS)))
    w = {k: rng.choice([0.0, 0.1, 0.3, 0.6, 1.0]) for k in ("gap_closed", "p_hit", "changes", "trainer_load",
                                                            "fairness")}
    w["gap_closed"] = max(w["gap_closed"], 0.1)
    return StrategySpec(name=f"random {i}", levers=levers, priority=rng.sample(list(PRIORITIES), rng.randint(0, 2)),
                        target_shift=rng.choice(["any", "any", "day", "night", "rotating"]), weights=Weights(**w),
                        caps=Caps(max_new_sessions=rng.randint(0, 4), max_moves_per_driver=rng.randint(0, 1),
                                  max_group_share=rng.choice([0.3, 0.5, 0.8, 1.0])))


@pytest.fixture(scope="module")
def seed42():
    db = build_world(42, 20)
    now = get_sim_now(db)
    showup = build_showup(db, now)
    alerts = active_alerts(db, "all")
    cands = {a.id: build_candidates(db, a, now, showup) for a in alerts}
    yield db, now, showup, alerts, cands
    db.close()


def test_seed42_has_alerts_of_each_kind(seed42):
    db, _, _, alerts, _ = seed42
    assert len(alerts) >= 3
    assert {"capacity_gap", "pool_gap"} <= {a.shortfall_type for a in alerts}


def test_fifty_random_solves_are_valid_and_fast(seed42):
    db, now, showup, alerts, cands = seed42
    rng = random.Random(42)
    limit = get_settings().SOLVER_TIME_LIMIT_SECONDS
    non_empty = 0
    for i in range(50):
        alert = rng.choice(alerts)
        r = solve(db, alert, random_spec(rng, i), seed=rng.randint(0, 999), candidates=cands[alert.id],
                  showup=showup, now=now)
        assert r.status != "invalid", r.extra
        if r.plan.actions:
            non_empty += 1
            assert r.check.is_valid, r.check.violations
        assert r.stats["wall_time"] <= limit + ALLOWANCE, (i, r.stats)
    assert non_empty >= 10      # Hazmat (pool cap) and narrow random specs give empty plans


@pytest.mark.parametrize("seed", [42, 1, 2])
def test_solver_gain_at_least_greedy(seed):
    db = build_world(seed, 20)
    now = get_sim_now(db)
    showup = build_showup(db, now)
    wins = total = 0
    for alert in active_alerts(db, "all"):
        c = build_candidates(db, alert, now, showup)
        s = solve(db, alert, GAP_FOCUS, seed=seed, candidates=c, showup=showup, now=now)
        g = greedy(db, alert, c, showup, now)
        assert s.status != "invalid" and g.status != "invalid"
        total += 1
        wins += s.scores["expected_gain"] >= g.scores["expected_gain"] - 1e-6
    db.close()
    assert total and wins >= 0.8 * total, (wins, total)


def _counts(engine) -> dict[str, int]:
    with Session(engine) as db:
        return {t.name: db.scalar(select(func.count()).select_from(t)) for t in Base.metadata.sorted_tables}


def test_try_endpoint_returns_a_checked_plan_and_writes_nothing(client, engine):
    assert client.post("/api/sim/reset", json={"seed": 42}).status_code == 200
    with Session(engine) as db:
        course = db.scalars(select(Course).where(Course.code.isnot(None)).order_by(Course.id)).first()
        now = get_sim_now(db)
        db.add(Alert(course_id=course.id, status="open", risk_level="high", shortfall_type="capacity_gap",
                     details={}, opened_at=now, updated_at=now))
        db.commit()
        alert_id = db.scalars(select(Alert.id).order_by(Alert.id.desc())).first()
    before = _counts(engine)
    r = client.post("/api/solver/try", json={"alert_id": alert_id, "spec": GAP_FOCUS.model_dump(), "seed": 3})
    assert r.status_code == 200, r.text
    out = r.json()
    assert {"status", "plan", "scores", "stats", "check"} <= set(out)
    if out["plan"]["actions"]:
        assert out["check"]["is_valid"]
    assert _counts(engine) == before

    missing = client.post("/api/solver/try", json={"alert_id": 999999, "spec": GAP_FOCUS.model_dump()})
    assert missing.status_code == 404 and missing.json()["code"] == "not_found"
    bad = client.post("/api/solver/try", json={"alert_id": alert_id, "spec": {"name": "x", "levers": []}})
    assert bad.status_code == 422
