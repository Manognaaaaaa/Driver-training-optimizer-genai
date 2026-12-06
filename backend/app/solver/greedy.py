"""A simple greedy baseline: the comparison for CP-SAT and the fallback when no LLM spec is available.

1. Fill free seats in existing sessions, emptiest session first, with the drivers most likely to show up.
2. Then open up to 2 new sessions in the slots most drivers can attend (at least 4 drivers, trainer and
   room free, trainer weekly load respected), filled the same way.
It never moves a driver, and it stops once the course's shortfall is closed.

Every (driver, session) pair comes from build_candidates, so the checker already allowed it on the base
snapshot. Each driver gets at most one session, so a booking can only clash with another booking of
the plan through capacity, trainer or room, which are tracked here. The plan still goes through
check_plan in finish() (rule 4).
"""

from __future__ import annotations

import time
from collections import defaultdict
from datetime import datetime

from sqlalchemy.orm import Session

from app.models import Alert
from app.services import constraints as cc
from app.services.common import sim_now
from app.simulator import rules
from app.solver.candidates import Candidates, Option, Pair, build_candidates
from app.solver.result import SolverResult, build_plan, finish
from app.solver.showup import ShowUpModel, build_showup

MAX_NEW = 2


def _overlap(a: Option, b: Option) -> bool:
    return a.start < b.end and b.start < a.end


def greedy(db: Session, alert: Alert, candidates: Candidates | None = None, showup: ShowUpModel | None = None,
           now: datetime | None = None) -> SolverResult:
    started = time.perf_counter()
    now = now or (candidates.now if candidates else sim_now(db))
    showup = showup or build_showup(db, now)
    c = candidates or build_candidates(db, alert, now, showup)
    shortfall = c.baseline.shortfall

    by_ref: dict = defaultdict(list)
    for p in c.pairs:
        if p.kind == "enroll" and p.gain > 0:
            by_ref[p.ref].append(p)
    for ps in by_ref.values():
        ps.sort(key=lambda p: (-p.p, p.driver_id))

    placed: set[int] = set()
    chosen: list[Pair] = []
    gain = 0.0

    def fill(ref, seats: int) -> list[Pair]:
        nonlocal gain
        out = []
        for p in by_ref.get(ref, []):
            if len(out) >= seats or gain >= shortfall:
                break
            if p.driver_id in placed:
                continue
            out.append(p)
            placed.add(p.driver_id)
            gain += p.gain
        return out

    # 1. existing sessions, emptiest first
    for o in sorted(c.existing, key=lambda o: (o.booked / max(o.capacity, 1), o.start, str(o.ref))):
        if o.free > 0 and gain < shortfall:
            chosen += fill(o.ref, o.free)

    # 2. new sessions in the slots most remaining drivers can attend
    opened: list[tuple[Option, int]] = []
    week_left = dict(c.trainer_week_left)
    while len(opened) < MAX_NEW and gain < shortfall:
        best = None
        for o in c.new:
            if any(o.ref == x.ref for x, _ in opened):
                continue
            if week_left.get((o.trainer_id, cc.week_start(o.start.date())), 0) <= 0:
                continue
            if any(_overlap(o, x) and (o.trainer_id == x.trainer_id or o.room_id == x.room_id) for x, _ in opened):
                continue
            free = [p for p in by_ref.get(o.ref, []) if p.driver_id not in placed]
            if len(free) < rules.NEW_SESSION_MIN_DRIVERS:
                continue
            key = (-min(len(free), o.capacity), o.start, str(o.ref))
            if best is None or key < best[0]:
                best = (key, o)
        if best is None:
            break
        o = best[1]
        # the minimum of 4 drivers is always placed, even past the shortfall, or the session would be invalid
        before = gain
        taken = []
        for p in by_ref[o.ref]:
            if len(taken) >= o.capacity:
                break
            if p.driver_id in placed:
                continue
            if len(taken) >= rules.NEW_SESSION_MIN_DRIVERS and gain >= shortfall:
                break
            taken.append(p)
            placed.add(p.driver_id)
            gain += p.gain
        if len(taken) < rules.NEW_SESSION_MIN_DRIVERS:     # cannot happen, kept as a guard
            for p in taken:
                placed.discard(p.driver_id)
            gain = before
            break
        chosen += taken
        opened.append((o, o.capacity))
        week_left[(o.trainer_id, cc.week_start(o.start.date()))] -= 1

    stats = {"wall_time": round(time.perf_counter() - started, 3), "pairs": len(c.pairs), "method": "greedy"}
    plan = build_plan(c, alert, opened, chosen)
    if not plan.actions:
        reason = ("No improvement is possible: the course cannot usefully add completions." if shortfall <= 0
                  else "No free seat or new session could be filled.")
        return finish(db, alert, c, plan, "no_improvement" if shortfall <= 0 else "no_candidates", reason, stats,
                      showup)
    return finish(db, alert, c, plan, "ok", None, stats, showup, round(min(gain, shortfall), 3))
