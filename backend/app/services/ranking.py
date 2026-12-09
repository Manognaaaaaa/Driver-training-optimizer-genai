"""Plan scores, computed from the plan's actions alone (not from the solver's numbers).

Phase 6 uses this to cross-check the solver and to score greedy plans. Phase 9 adds Pareto ranking
and trade-off tags on top of these scores (select_top, rank_run, at the end of this file).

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
from dataclasses import dataclass, field
from datetime import datetime

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Alert, PlannerRun
from app.models import Plan as PlanRow
from app.schemas.plan import AddSession, EnrollDriver, MoveDriver, Plan
from app.services import audit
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


# ---- Phase 9: Pareto ranking and trade-off tags -------------------------------------------------

TAG_P_HIT = "Highest chance of hitting target"
TAG_FEWEST = "Fewest changes"
TAG_FAIREST = "Fairest"
TAG_ALTERNATIVE = "Strong alternative"
FEWEST_MIN_P_HIT = 0.5
MAX_PICKS = 3


@dataclass(frozen=True)
class Candidate:
    """The numbers ranking needs from one plan. Built from Plan.scores, or by hand in tests."""
    id: int
    plan_hash: str
    gain: float
    p_hit: float
    changes: int            # moves + enrolls
    hours: float            # trainer hours of new sessions
    fairness: int
    source: str = "solver"

    def objectives(self) -> tuple[float, ...]:
        """All objectives as 'higher is better'."""
        return (self.gain, self.p_hit, -self.changes, -self.hours, -self.fairness)


@dataclass
class Pick:
    candidate: Candidate
    rank: int
    tag: str
    extra_tags: list[str] = field(default_factory=list)


@dataclass
class Selection:
    picks: list[Pick]
    non_dominated: list[Candidate]
    kept: list[Candidate]                 # after dropping zero gain and duplicates
    dropped_zero_gain: int = 0
    dropped_duplicates: int = 0


def dominates(a: Candidate, b: Candidate) -> bool:
    """a is at least as good as b on every objective and better on at least one."""
    oa, ob = a.objectives(), b.objectives()
    return all(x >= y for x, y in zip(oa, ob)) and any(x > y for x, y in zip(oa, ob))


def _by_p_hit(c: Candidate) -> tuple:
    return (-c.p_hit, -c.gain, c.changes, c.id)


def select_top(cands: list[Candidate]) -> Selection:
    """Drop zero gain and duplicates, keep the non-dominated set, then pick up to 3 tagged plans.

    Tags in order: highest p_hit, fewest changes (among p_hit >= 0.5 if any), lowest fairness gap.
    A plan that wins two tags keeps the first and lists the rest as extra tags; each freed slot goes to
    the next best non-dominated plan by p_hit, tagged "Strong alternative".
    """
    positive = [c for c in cands if c.gain > 0]
    kept: list[Candidate] = []
    seen: set[str] = set()
    for c in sorted(positive, key=lambda c: c.id):          # lowest id wins a duplicate
        if c.plan_hash in seen:
            continue
        seen.add(c.plan_hash)
        kept.append(c)
    sel = Selection(picks=[], non_dominated=[], kept=kept, dropped_zero_gain=len(cands) - len(positive),
                    dropped_duplicates=len(positive) - len(kept))
    nd = [c for c in kept if not any(dominates(o, c) for o in kept if o is not c)]
    sel.non_dominated = sorted(nd, key=_by_p_hit)
    if not nd:
        return sel

    sure = [c for c in nd if c.p_hit >= FEWEST_MIN_P_HIT] or nd
    winners = [
        (TAG_P_HIT, min(nd, key=_by_p_hit)),
        (TAG_FEWEST, min(sure, key=lambda c: (c.changes, -c.p_hit, -c.gain, c.id))),
        (TAG_FAIREST, min(nd, key=lambda c: (c.fairness, -c.p_hit, c.changes, c.id))),
    ]
    tags: dict[int, list[str]] = {}
    order: list[Candidate] = []
    for tag, c in winners:
        if c.id in tags:
            tags[c.id].append(tag)
        else:
            tags[c.id] = [tag]
            order.append(c)
    for c in sel.non_dominated:                              # fill freed slots by p_hit
        if len(order) >= MAX_PICKS:
            break
        if c.id not in tags:
            tags[c.id] = [TAG_ALTERNATIVE]
            order.append(c)
    sel.picks = [Pick(c, i + 1, tags[c.id][0], tags[c.id][1:]) for i, c in enumerate(order[:MAX_PICKS])]
    return sel


def candidate_of(p: PlanRow) -> Candidate:
    s = p.scores or {}
    return Candidate(id=p.id, plan_hash=p.plan_hash, gain=float(s.get("expected_gain", 0.0)),
                     p_hit=float(s.get("p_hit_after", 0.0)),
                     changes=int(s.get("n_moves", 0)) + int(s.get("n_enrolls", 0)),
                     hours=float(s.get("trainer_hours", 0.0)), fairness=int(s.get("fairness_gap", 0)),
                     source=p.source)


def rank_run(db: Session, run: PlannerRun) -> Selection:
    """Rank one finished run's valid proposed plans and store is_pareto, rank and tag.

    Every other proposed plan of this alert (this run and earlier runs) is superseded, so only the
    newest picks can be approved. Flushes; the caller commits.
    """
    run_ids = list(db.scalars(select(PlannerRun.id).where(PlannerRun.alert_id == run.alert_id)))
    proposed = db.scalars(select(PlanRow).where(PlanRow.run_id.in_(run_ids), PlanRow.status == "proposed")
                          .order_by(PlanRow.id)).all()
    mine = [p for p in proposed if p.run_id == run.id and p.is_valid and p.actions]
    sel = select_top([candidate_of(p) for p in mine])
    nd_ids = {c.id for c in sel.non_dominated}
    picks = {pk.candidate.id: pk for pk in sel.picks}
    for p in proposed:
        p.is_pareto = p.id in nd_ids
        pk = picks.get(p.id)
        if pk is None:
            p.rank, p.tag, p.status = None, None, "superseded"
        else:
            p.rank, p.tag = pk.rank, pk.tag
    summary = {"candidates": len(mine), "dropped_zero_gain": sel.dropped_zero_gain,
               "dropped_duplicates": sel.dropped_duplicates, "non_dominated": len(sel.non_dominated),
               "picked": [{"plan_id": pk.candidate.id, "rank": pk.rank, "tag": pk.tag, "extra_tags": pk.extra_tags,
                           "source": pk.candidate.source} for pk in sel.picks]}
    run.details = {**(run.details or {}), "ranking": summary}
    db.flush()
    audit.record(db, "plans_ranked", "planner_run", run.id, actor="system", **{k: v for k, v in summary.items()
                                                                                  if k != "picked"},
                 picked=[{"plan_id": x["plan_id"], "tag": x["tag"]} for x in summary["picked"]])
    return sel
