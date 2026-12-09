"""CP-SAT: turn one strategy spec into an exact plan for one alert.

Variables
- x[d, s] = 1 if driver d gets session s (an existing session or a candidate new one). For a driver who
  is already booked, any x is a move away from the current session.
- open[k] = 1 if candidate new session k is created.

Every x comes from a pair the checker allowed (candidates.py), so the solver can only combine
choices; the constraints below make the combination legal too.

Objective, in "completion equivalents" scaled to integers (SCALE points = 1 completion):
  + w.gap_closed  x expected completions gained, capped at what the course can still usefully add
  + w.p_hit       x P_HIT_VALUE x (p_hit after - p_hit before), from a lookup table over the gain
  - w.changes     x CHANGE_COST per move
  - w.trainer_load x HOUR_COST per new-session hour
  - w.fairness    x FAIRNESS_COST x the largest shift or depot group's change count
  - ACTION_COST per action, so nothing is added that does not earn its place
  + tie-breaks from the priority list (each at most a few points)
The weights are normalised to sum to 1.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any
from collections import defaultdict
from datetime import datetime

from ortools.sat.python import cp_model
from sqlalchemy.orm import Session

from app.config import get_settings
from app.llm.schemas import StrategySpec
from app.models import Alert
from app.schemas.plan import Plan
from app.services.common import sim_now
from app.services.constraints import week_start
from app.services.ranking import p_hit_after
from app.simulator import rules
from app.solver.candidates import Candidates, Option, Pair, build_candidates
from app.solver.result import SolverResult, build_plan, finish
from app.solver.showup import ShowUpModel, build_showup

SCALE = 100_000          # points per completion equivalent
P_HIT_VALUE = 20.0       # a p_hit gain of 1.0 is worth 20 completions
CHANGE_COST = 0.1        # one move costs 0.1 completion at full weight
HOUR_COST = 0.1          # one new-session hour costs 0.1 completion at full weight
FAIRNESS_COST = 0.1      # per change in the largest group
ACTION_COST = 50         # points per action (0.0005 completion)
TIE_POINTS = 3           # per priority rank unit
PER_SESSION = 3          # drivers kept per seat of a session
PER_DRIVER = 8           # sessions kept per driver


def usable_pairs(c: Candidates, spec: StrategySpec) -> tuple[list[Pair], list[Option]]:
    """Apply the spec's levers and filters to the candidate pairs and new sessions."""
    lv = set(spec.levers)
    new_ok = "add_sessions" in lv and spec.caps.max_new_sessions > 0
    moves_ok = "move_to_fitting_shift_slot" in lv and spec.caps.max_moves_per_driver >= 1
    news = [o for o in c.new if new_ok and (not o.evening or "use_evening_slots" in lv)]
    new_refs = {o.ref for o in news}
    out = []
    for p in c.pairs:
        is_new = isinstance(p.ref, str)
        if is_new and p.ref not in new_refs:
            continue
        if p.kind == "move" and not moves_ok:
            continue
        if p.kind == "enroll" and not is_new and "fill_free_seats" not in lv:
            continue
        if p.kind == "enroll" and spec.target_shift != "any" and c.drivers[p.driver_id].shift != spec.target_shift:
            continue
        if "prefer_high_show_up" in lv and p.p < c.baseline.show:
            continue
        out.append(p)
    return prune(c, out, large="larger_sessions" in lv), news


def prune(c: Candidates, pairs: list[Pair], large: bool) -> list[Pair]:
    """Keep the pairs worth considering. Many drivers are interchangeable, and thousands of near-identical
    variables stall the search. Each session keeps its best PER_SESSION x capacity drivers by gain, and each
    driver keeps their best PER_DRIVER sessions. Order is fixed (gain, then id), so pruning is repeatable."""
    by_ref: dict = defaultdict(list)
    for p in pairs:
        by_ref[p.ref].append(p)
    kept = []
    for ref, ps in by_ref.items():
        o = c.option(ref)
        seats = (o.capacity_large if large else o.capacity) if o.is_new else o.free + sum(
            1 for g in c.drivers.values() if g.booked_ref == ref)
        ps.sort(key=lambda p: (-p.gain, p.driver_id))
        kept += ps[:max(PER_SESSION * seats, rules.NEW_SESSION_MIN_DRIVERS)]
    by_driver: dict = defaultdict(list)
    for p in kept:
        by_driver[p.driver_id].append(p)
    out = []
    for d, ps in by_driver.items():
        ps.sort(key=lambda p: (-p.gain, str(p.ref)))
        out += ps[:PER_DRIVER]
    return sorted(out, key=lambda p: (str(p.ref), p.driver_id))


def warm_start(c: Candidates, spec: StrategySpec, pairs: list[Pair], news: list[Option]) -> tuple[set, set]:
    """A quick, deterministic starting point for the search: open the new sessions with the most gain
    (respecting the session cap, clashes and trainer load), fill them with the drivers who gain most,
    then fill free existing seats with positive-gain enrolls. CP-SAT repairs it if a cap is broken."""
    large = "larger_sessions" in spec.levers
    by_ref = defaultdict(list)
    for p in pairs:
        by_ref[p.ref].append(p)
    for ps in by_ref.values():
        ps.sort(key=lambda p: (-p.gain, p.driver_id))
    used: set[int] = set()
    chosen: set = set()
    opened: list[Option] = []
    load: dict = defaultdict(int)

    def take(ref, limit: int) -> list[Pair]:
        got = []
        for p in by_ref.get(ref, []):
            if len(got) >= limit or p.gain <= 0:
                break
            if p.driver_id not in used:
                got.append(p)
        return got

    def value(o: Option) -> float:
        return sum(p.gain for p in take(o.ref, o.capacity_large if large else o.capacity))

    for o in sorted(news, key=lambda o: (-value(o), o.start, str(o.ref))):
        if len(opened) >= spec.caps.max_new_sessions:
            break
        key = (o.trainer_id, week_start(o.start.date()))
        if load[key] >= c.trainer_week_left.get(key, 0):
            continue
        if any((o.trainer_id == b.trainer_id or o.room_id == b.room_id) and _overlap(o, b) for b in opened):
            continue
        got = take(o.ref, o.capacity_large if large else o.capacity)
        if len(got) < rules.NEW_SESSION_MIN_DRIVERS:
            continue
        opened.append(o)
        load[key] += 1
        for p in got:
            used.add(p.driver_id)
            chosen.add((p.driver_id, p.ref))
    for o in c.existing:
        for p in [p for p in take(o.ref, o.free) if p.kind == "enroll"]:
            used.add(p.driver_id)
            chosen.add((p.driver_id, p.ref))
    return chosen, {o.ref for o in opened}


def _configured_solver(limit: float, seed: int, workers: int) -> cp_model.CpSolver:
    solver = cp_model.CpSolver()
    prm = solver.parameters
    prm.max_deterministic_time = limit
    # Only a safety net: deterministic time should always stop first (stats["stopped_by_clock"] says if not).
    prm.max_time_in_seconds = max(limit, float(get_settings().SOLVER_WALL_LIMIT_SECONDS))
    prm.relative_gap_limit = get_settings().SOLVER_GAP_LIMIT
    prm.random_seed = seed
    prm.num_workers = workers
    prm.interleave_search = workers > 1      # interleaved workers keep a multi-worker search deterministic
    # Presolve's symmetry and big-overlap passes spent most of the budget on these models without helping.
    prm.symmetry_level = 0
    prm.find_big_linear_overlap = False
    # No repair_hint: with interleave_search it aborted the process ("heuristics.fixed_search != nullptr")
    # in about half of the stress runs on seed 42. The hint alone gives the same plans.
    prm.repair_hint = False
    return solver


def _better(st_new: int, new: cp_model.CpSolver, st_old: int, old: cp_model.CpSolver) -> bool:
    """Optimal beats feasible beats nothing; between two plans the higher objective wins (ties: the first)."""
    rank = {cp_model.OPTIMAL: 2, cp_model.FEASIBLE: 1}
    a, b = rank.get(st_new, 0), rank.get(st_old, 0)
    if a and b:
        return new.ObjectiveValue() > old.ObjectiveValue() or (a > b and new.ObjectiveValue() == old.ObjectiveValue())
    return a > b


def _overlap(a: Option, b: Option) -> bool:
    return a.start < b.end and b.start < a.end


@dataclass
class Search:
    """What the CP-SAT search found, before the checker and scoring (which need the database)."""
    plan: Plan
    status: str                    # ok | no_improvement | no_candidates | infeasible
    reason: str | None
    stats: dict[str, Any]
    gain: float = 0.0


def solve(db: Session, alert: Alert, spec: StrategySpec, seed: int = 0, candidates: Candidates | None = None,
          showup: ShowUpModel | None = None, now: datetime | None = None,
          time_limit: float | None = None) -> SolverResult:
    """Search, then check and score the plan (rule 4)."""
    now = now or (candidates.now if candidates else sim_now(db))
    showup = showup or build_showup(db, now)
    c = candidates or build_candidates(db, alert, now, showup)
    s = search(c, alert.id, spec, seed, time_limit)
    return finish_search(db, alert, c, s, showup)


def finish_search(db: Session, alert: Alert, c: Candidates, s: Search, showup: ShowUpModel) -> SolverResult:
    return finish(db, alert, c, s.plan, s.status, s.reason, s.stats, showup, s.gain)


def search(c: Candidates, alert_id: int, spec: StrategySpec, seed: int = 0,
           time_limit: float | None = None) -> Search:
    """Build the CP-SAT model for one spec and solve it. Touches no database and no shared state, so
    several specs can be searched at once in threads (CP-SAT releases the GIL while it solves)."""
    started = time.perf_counter()
    limit = float(time_limit if time_limit is not None else get_settings().SOLVER_TIME_LIMIT_SECONDS)
    w = spec.weights.normalised()
    empty = Plan(course_id=c.course_id, alert_id=alert_id, actions=[])
    pairs, news = usable_pairs(c, spec)
    base = c.baseline
    if not pairs:
        return Search(empty, "no_candidates", "No driver can be placed with these levers.",
                      {"wall_time": round(time.perf_counter() - started, 3)})

    m = cp_model.CpModel()
    x = {(p.driver_id, p.ref): m.NewBoolVar(f"x_{p.driver_id}_{p.ref}") for p in pairs}
    by_driver, by_ref = defaultdict(list), defaultdict(list)
    for p in pairs:
        by_driver[p.driver_id].append(p)
        by_ref[p.ref].append(p)
    opened = {o.ref: m.NewBoolVar(f"open_{o.ref}") for o in news if by_ref.get(o.ref)}
    large = "larger_sessions" in spec.levers

    # each driver at most one new assignment (for a booked driver, that is a move)
    for d, ps in by_driver.items():
        m.AddAtMostOne(x[d, p.ref] for p in ps)
    moved = {d: sum(x[d, p.ref] for p in ps if p.kind == "move") for d, ps in by_driver.items()}

    # existing sessions: move-ins only into seats free before the plan; all arrivals into free + freed
    for o in c.existing:
        arrivals = [x[p.driver_id, o.ref] for p in by_ref.get(o.ref, [])]
        move_ins = [x[p.driver_id, o.ref] for p in by_ref.get(o.ref, []) if p.kind == "move"]
        leaving = [moved[d] for d, g in c.drivers.items() if g.booked_ref == o.ref and d in moved]
        if move_ins:
            m.Add(sum(move_ins) <= o.free)
        if arrivals:
            m.Add(sum(arrivals) <= o.free + sum(leaving))

    # new sessions: open to use, at least 4 drivers, at most capacity
    for o in news:
        if o.ref not in opened:
            continue
        cap = o.capacity_large if large else o.capacity
        seats = [x[p.driver_id, o.ref] for p in by_ref[o.ref]]
        for v in seats:
            m.AddImplication(v, opened[o.ref])
        m.Add(sum(seats) >= rules.NEW_SESSION_MIN_DRIVERS * opened[o.ref])
        m.Add(sum(seats) <= cap * opened[o.ref])
    m.Add(sum(opened.values()) <= spec.caps.max_new_sessions)

    # trainer weekly load, and no trainer or room twice at the same time among new sessions
    load = defaultdict(list)
    for o in news:
        if o.ref in opened:
            load[(o.trainer_id, week_start(o.start.date()))].append(opened[o.ref])
    for key, vs in load.items():
        m.Add(sum(vs) <= c.trainer_week_left.get(key, 0))
    live = [o for o in news if o.ref in opened]
    for i, a in enumerate(live):
        for b in live[i + 1:]:
            if (a.trainer_id == b.trainer_id or a.room_id == b.room_id) and _overlap(a, b):
                m.AddBoolOr([opened[a.ref].Not(), opened[b.ref].Not()])

    # plan size
    n_actions = sum(x.values()) + sum(opened.values())
    m.Add(n_actions <= rules.MAX_PLAN_ACTIONS)

    # groups: fairness and the share cap (only once there are at least 5 changes)
    total = sum(x.values())
    groups: dict[str, list] = defaultdict(list)
    for p in pairs:
        g = c.drivers[p.driver_id]
        groups[f"shift:{g.shift}"].append(x[p.driver_id, p.ref])
        groups[f"depot:{g.depot}"].append(x[p.driver_id, p.ref])
    group_vars = {}
    for name, vs in groups.items():
        gv = m.NewIntVar(0, len(vs), f"g_{name}")
        m.Add(gv == sum(vs))
        group_vars[name] = gv
    largest = m.NewIntVar(0, len(pairs), "largest_group")
    m.AddMaxEquality(largest, list(group_vars.values()))
    if spec.caps.max_group_share < 1.0:
        big = m.NewBoolVar("five_or_more")
        m.Add(total >= 5).OnlyEnforceIf(big)
        m.Add(total <= 4).OnlyEnforceIf(big.Not())
        share = round(spec.caps.max_group_share * 100)
        for gv in group_vars.values():
            m.Add(100 * gv <= share * total).OnlyEnforceIf(big)

    # gain in hundredths, capped at the shortfall
    gain_h = sum(round(p.gain * 100) * x[p.driver_id, p.ref] for p in pairs)
    lo = sum(min(round(p.gain * 100), 0) for p in pairs)
    hi = sum(max(round(p.gain * 100), 0) for p in pairs)
    g_var = m.NewIntVar(lo, max(hi, 0), "gain")
    m.Add(g_var == gain_h)
    terms = []
    cap_h = round(base.shortfall * 100)
    if cap_h > 0 and w.gap_closed > 0:
        g_cap = m.NewIntVar(lo, cap_h, "gain_capped")
        m.AddMinEquality(g_cap, [g_var, m.NewConstant(cap_h)])
        terms.append(round(w.gap_closed * SCALE / 100) * g_cap)

    # p_hit gain from a table over the gain in tenths
    if w.p_hit > 0:
        head = max(0.0, base.ceiling - base.projected)
        top = max(0, min(hi // 10 + 1, int(head * 10) + 1))
        if top > 0:
            g_tenth = m.NewIntVar(lo // 10 - 1, hi // 10 + 1, "gain_tenths")
            m.Add(10 * g_tenth <= g_var)
            m.Add(10 * g_tenth > g_var - 10)
            idx = m.NewIntVar(0, top, "p_idx")
            clipped = m.NewIntVar(0, hi // 10 + 1, "gain_tenths_pos")
            m.AddMaxEquality(clipped, [g_tenth, m.NewConstant(0)])
            m.AddMinEquality(idx, [clipped, m.NewConstant(top)])
            before = p_hit_after(base, 0.0)
            table = [round((p_hit_after(base, i / 10) - before) * 10_000) for i in range(top + 1)]
            p_gain = m.NewIntVar(min(table), max(table), "p_hit_gain")
            m.AddElement(idx, table, p_gain)
            terms.append(round(w.p_hit * P_HIT_VALUE * SCALE / 10_000) * p_gain)

    n_moves = sum(x[p.driver_id, p.ref] for p in pairs if p.kind == "move")
    terms.append(-round(w.changes * CHANGE_COST * SCALE) * n_moves)
    hours = c.duration_hours
    terms.append(-round(w.trainer_load * HOUR_COST * SCALE * hours) * sum(opened.values()))
    terms.append(-round(w.fairness * FAIRNESS_COST * SCALE) * largest)
    terms.append(-ACTION_COST * n_actions)

    # tie-breaks from the priority list: rank 1 counts 3, rank 2 counts 2, then 1
    span = max((c.horizon[1] - c.horizon[0]).days, 1)
    for rank, pr in enumerate(spec.priority):
        r = TIE_POINTS * max(3 - rank, 1)
        if pr == "unbooked_first":
            terms.append(r * sum(x[p.driver_id, p.ref] for p in pairs if p.kind == "enroll"))
        elif pr == "high_show_up_first":
            terms.append(sum(round(r * p.p) * x[p.driver_id, p.ref] for p in pairs))
        elif pr == "earliest_session_first":
            terms.append(sum(round(r * (1 - (c.option(p.ref).start - c.horizon[0]).days / span))
                             * x[p.driver_id, p.ref] for p in pairs))
        elif pr in ("spread_depots", "spread_shifts"):
            prefix = "depot:" if pr == "spread_depots" else "shift:"
            spread = m.NewIntVar(0, len(pairs), f"spread_{prefix}")
            m.AddMaxEquality(spread, [v for k, v in group_vars.items() if k.startswith(prefix)])
            terms.append(-r * spread)
    m.Maximize(sum(terms))

    hint_pairs, hint_open = warm_start(c, spec, pairs, news)
    for (d, ref), v in x.items():
        m.AddHint(v, int((d, ref) in hint_pairs))
    for ref, v in opened.items():
        m.AddHint(v, int(ref in hint_open))

    # Repeatable by design: every search is stopped by deterministic time (a work count, not the clock) or
    # by reaching SOLVER_GAP_LIMIT of the proven bound, so the same seed gives the same plan, alone or in
    # parallel with other specs. First one worker (fast on most specs). Only if it does not prove its plan
    # optimal, the interleaved 4-worker search (also deterministic) runs too and the better plan is kept:
    # it handles the hard specs (moves with tight group caps) where one worker can find no plan at all.
    solver, status, tries = None, cp_model.UNKNOWN, []
    for workers in (1, 4):
        if workers == 4 and status == cp_model.OPTIMAL:
            break
        s2 = _configured_solver(limit, seed, workers)
        st2 = s2.Solve(m)
        tries.append({"workers": workers, "status": s2.StatusName(st2), "wall": round(s2.wall_time, 3),
                      "objective": s2.ObjectiveValue() if st2 in (cp_model.OPTIMAL, cp_model.FEASIBLE) else None})
        if solver is None or _better(st2, s2, status, solver):
            solver, status = s2, st2
    name = solver.StatusName(status)
    clock = max(1.0, float(get_settings().SOLVER_WALL_LIMIT_SECONDS))
    stats = {"status": name, "objective": solver.ObjectiveValue() if status in (cp_model.OPTIMAL, cp_model.FEASIBLE)
             else None, "wall_time": round(time.perf_counter() - started, 3),
             "solve_time": round(sum(t["wall"] for t in tries), 3), "variables": len(m.Proto().variables),
             "constraints": len(m.Proto().constraints), "pairs": len(pairs), "new_options": len(opened),
             "tries": tries, "stopped_by_clock": any(t["wall"] >= clock - 0.05 for t in tries)}
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return Search(empty, "infeasible", f"The solver found no plan ({name}).", stats)

    chosen = [p for p in pairs if solver.Value(x[p.driver_id, p.ref])]
    open_now = [(o, o.capacity_large if large else o.capacity) for o in news
                if o.ref in opened and solver.Value(opened[o.ref])]
    if not chosen:
        return Search(empty, "no_improvement", "No change improves on the current schedule for this strategy.", stats)
    gain = sum(p.gain for p in chosen)
    plan = build_plan(c, alert_id, open_now, chosen)
    return Search(plan, "ok", None, stats, round(min(gain, base.shortfall), 3))
