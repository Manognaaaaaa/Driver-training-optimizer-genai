"""Plan scores, computed from the plan's actions alone (not from the solver's numbers).

Phase 6 uses this to cross-check the solver and to score greedy plans. Phase 9 adds Pareto ranking
and trade-off tags on top of these scores.

Gain is measured against the Phase 4 forecast (see solver/candidates.Pair):
- enroll into an existing session: p - fill x show
- enroll into a new session: p
- move: p(new session) - p(current session)
p_hit after the plan uses the Phase 4 projection with the mean raised by the gain (never past the pool
ceiling) and the variance changed by the seats the plan adds or swaps.
"""

from __future__ import annotations

import math
from collections import Counter
from datetime import datetime

from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.models import Alert
from app.schemas.plan import AddSession, EnrollDriver, MoveDriver, Plan
from app.services import constraints as cc
from app.services.common import sim_now
from app.services.forecasting import forecast_all, normal_cdf
from app.solver.candidates import Baseline, baseline_of
from app.solver.showup import ShowUpModel, build_showup


class PlanScores(BaseModel):
    expected_gain: float           # capped at what the course can still usefully add
    raw_gain: float
    p_hit_before: float
    p_hit_after: float
    n_moves: int
    n_enrolls: int
    n_new_sessions: int
    trainer_hours: float
    fairness_gap: int              # changes in the largest single shift or depot group
    changes_by_shift: dict[str, int]
    changes_by_depot: dict[str, int]


def p_hit_after(base: Baseline, gain: float, var_delta: float = 0.0) -> float:
    """P(final >= target) after adding `gain` expected completions and `var_delta` variance."""
    if base.attended >= base.target:
        return 1.0
    if base.ceiling < base.target:
        return 0.0
    mean = min(base.projected + gain, base.ceiling)
    sd = math.sqrt(max(base.sd ** 2 + var_delta, 0.0))
    if sd == 0:
        return 1.0 if mean >= base.target else 0.0
    return 1 - normal_cdf((base.target - 0.5 - mean) / sd)


def score_plan(db: Session, alert: Alert, plan: Plan, now: datetime | None = None,
               showup: ShowUpModel | None = None) -> PlanScores:
    now = now or sim_now(db)
    base = baseline_of(forecast_all(db, now)[alert.course_id])
    showup = showup or build_showup(db, now)
    snap = cc.load_snapshot(db, plan, now)
    q = base.fill * base.show
    new_times: dict[str, tuple[datetime, datetime]] = {}
    gain = var_delta = hours = 0.0
    n_moves = n_enrolls = 0
    by_shift: Counter = Counter()
    by_depot: Counter = Counter()

    def predict(driver_id: int, start: datetime, end: datetime) -> float:
        return showup.predict(alert.course_id, snap.drivers[driver_id].shift, start, end)

    def times(ref) -> tuple[datetime, datetime]:
        if isinstance(ref, str):
            return new_times[ref]
        s = snap.sessions[ref]
        return s.start, s.end

    for a in plan.actions:
        if isinstance(a, AddSession):
            new_times[a.temp_ref] = (a.start, a.end)
            hours += (a.end - a.start).total_seconds() / 3600
            continue
        d = snap.drivers[a.driver_id]
        by_shift[d.shift] += 1
        by_depot[d.depot] += 1
        if isinstance(a, EnrollDriver):
            n_enrolls += 1
            p = predict(a.driver_id, *times(a.session_ref))
            if isinstance(a.session_ref, str):
                gain += p
                var_delta += p * (1 - p)
            else:
                gain += p - q
                var_delta += p * (1 - p) - q * (1 - q)
        elif isinstance(a, MoveDriver):
            n_moves += 1
            p_new = predict(a.driver_id, *times(a.to_session_ref))
            p_old = predict(a.driver_id, *times(a.from_session_id))
            gain += p_new - p_old
            var_delta += p_new * (1 - p_new) - p_old * (1 - p_old)

    return PlanScores(
        expected_gain=round(min(gain, base.shortfall), 3), raw_gain=round(gain, 3),
        p_hit_before=round(base.p_hit, 4), p_hit_after=round(p_hit_after(base, gain, var_delta), 4),
        n_moves=n_moves, n_enrolls=n_enrolls, n_new_sessions=len(new_times), trainer_hours=round(hours, 1),
        fairness_gap=max([*by_shift.values(), *by_depot.values()], default=0),
        changes_by_shift=dict(by_shift), changes_by_depot=dict(by_depot),
    )
