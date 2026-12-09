"""Time one planner run per step, without LLM time (FakeLLMClient, no network; CLAUDE.md rule 7).

    python -m scripts.profile_planner                 # seed 42 after 20 weeks, up to 3 alerts
    python -m scripts.profile_planner --alerts 2 --repeat 2

Builds a fresh database in a temporary folder, advances the simulator, then runs the full v2 planner
(round 1 with 5 specs, greedy, round 2 with 2 replacements, ranking, explainer) on each open alert.
The strategist and refine replies are scripted; the explainer gets an LLM error, so it writes its
template. Each step is timed by wrapping the functions the planner calls. Prints a markdown table.
"""

from __future__ import annotations

import argparse
import statistics
import tempfile
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.database import Base, make_engine
from app.llm import strategist
from app.llm.base import LLMError
from app.llm.budget import TokenBudget
from app.llm.fake import FakeLLMClient
from app.llm.router import LLMRouter
from app.models import Alert, Course, PlannerRun
from app.models import Plan as PlanRow
from app.services.planner_runs import start_run
from app.simulator.engine import advance
from app.simulator.seed import seed_database


def _spec(name, levers, main="gap_closed", new=2, moves=0, share=1.0, shift="any", priority=None):
    w = {"gap_closed": 0.1, "p_hit": 0.1, "changes": 0.1, "trainer_load": 0.1, "fairness": 0.1}
    w[main] = 0.8
    return {"name": name, "levers": levers, "priority": priority or [], "target_shift": shift, "weights": w,
            "caps": {"max_new_sessions": new, "max_moves_per_driver": moves, "max_group_share": share},
            "rationale": f"{name} focus."}


FIVE = [
    _spec("Gap first", ["add_sessions", "fill_free_seats", "move_to_fitting_shift_slot"], "gap_closed", 4, 1),
    _spec("Sure bets", ["add_sessions", "prefer_high_show_up"], "p_hit", 2),
    _spec("Few changes", ["fill_free_seats", "add_sessions"], "changes", 1),
    _spec("Light trainers", ["add_sessions", "larger_sessions"], "trainer_load", 1),
    _spec("Fair spread", ["add_sessions", "use_evening_slots"], "fairness", 2, share=0.5, priority=["spread_shifts"]),
]


def _refine() -> dict[str, Any]:
    a = _spec("Evening push", ["add_sessions", "use_evening_slots", "larger_sessions"], "gap_closed", 3)
    a.update(replaces="Light trainers", reason="Bigger evening rooms reach more drivers.")
    b = _spec("Night focus", ["add_sessions"], "p_hit", 2, shift="night")
    b.update(replaces="Fair spread", reason="Night drivers are the largest unplaced group.")
    return {"keep": ["Gap first", "Sure bets", "Few changes"], "replace": [a, b]}


class Timer:
    """Wraps module attributes and adds up the wall time spent in each."""

    def __init__(self) -> None:
        self.t: dict[str, float] = defaultdict(float)
        self.n: dict[str, int] = defaultdict(int)
        self._undo: list[tuple[Any, str, Any]] = []

    def wrap(self, module: Any, attr: str, label: str) -> None:
        fn = getattr(module, attr, None)
        if fn is None:          # lets the same script time older code (before the parallel search)
            return

        def timed(*a, **kw):
            s = time.perf_counter()
            try:
                return fn(*a, **kw)
            finally:
                self.t[label] += time.perf_counter() - s
                self.n[label] += 1
        setattr(module, attr, timed)
        self._undo.append((module, attr, fn))

    def restore(self) -> None:
        for module, attr, fn in reversed(self._undo):
            setattr(module, attr, fn)
        self._undo.clear()


def build_world(seed: int, days: int, folder: Path):
    eng = make_engine(f"sqlite:///{(folder / 'profile.db').as_posix()}")
    Base.metadata.create_all(eng)
    factory = sessionmaker(bind=eng, autoflush=False, expire_on_commit=False)
    db = factory()
    seed_database(db, seed)
    advance(db, days)
    db.commit()
    return eng, factory, db


def profile_alert(db, factory, alert: Alert) -> dict[str, Any]:
    fake = FakeLLMClient(script={"strategist": [{"strategies": FIVE}, _refine()],
                                 "explainer": [LLMError("unavailable", "profiling")] * 20})
    router = LLMRouter([fake], factory, Settings(_env_file=None, LLM_CACHE_ENABLED=False, LLM_DEMO_MODE=False),
                       budget=TokenBudget({}), sleep=lambda s: None)
    timer = Timer()
    for attr, label in (("build_showup", "show-up model"), ("build_candidates", "candidates"),
                        ("build_digest", "impact digest"), ("search_all", "CP-SAT searches (all specs)"),
                        ("finish_search", "check_plan + scores"), ("greedy", "greedy plan"),
                        ("rank_run", "ranking"), ("explain_alert", "explainer"),
                        ("_ask", "strategist LLM calls (fake)"), ("solve", "CP-SAT searches (all specs)")):
        timer.wrap(strategist, attr, label)
    try:
        run = start_run(db, alert.id)
        started = time.perf_counter()
        strategist.run_planner(db, run.id, router.call)
        db.commit()
        total = time.perf_counter() - started
    finally:
        timer.restore()
    plans = db.scalars(select(PlanRow).where(PlanRow.run_id == run.id, PlanRow.source == "solver")).all()
    steps = dict(timer.t)
    steps["  sum of single searches"] = sum((p.solver_stats or {}).get("wall_time") or 0 for p in plans)
    accounted = sum(v for k, v in steps.items() if not k.startswith("  "))
    steps["other (DB writes, progress saves)"] = max(0.0, total - accounted)
    clock = sum(1 for p in plans if (p.solver_stats or {}).get("stopped_by_clock"))
    statuses = [(p.solver_stats or {}).get("status") for p in plans]
    return {"alert_id": alert.id, "total": total, "steps": steps, "n_specs": len(plans), "statuses": statuses,
            "stopped_by_clock": clock,
            "ranked": [p.plan_hash for p in db.scalars(select(PlanRow).where(PlanRow.run_id == run.id,
                                                                             PlanRow.rank.is_not(None))
                                                         .order_by(PlanRow.rank))]}


ORDER = ["show-up model", "candidates", "impact digest", "strategist LLM calls (fake)", "CP-SAT searches (all specs)",
         "  sum of single searches", "check_plan + scores", "greedy plan", "ranking", "explainer",
         "other (DB writes, progress saves)"]


def table(results: list[dict[str, Any]]) -> str:
    lines = ["| Step | " + " | ".join(f"Alert {i + 1}" for i in range(len(results))) + " | Mean |",
             "|---|" + "---|" * (len(results) + 1)]
    for k in ORDER:
        vals = [r["steps"].get(k, 0.0) for r in results]
        name = k.strip() if not k.startswith("  ") else f"&nbsp;&nbsp;{k.strip()}"
        lines.append(f"| {name} | " + " | ".join(f"{v:.2f}" for v in vals) + f" | {statistics.mean(vals):.2f} |")
    tot = [r["total"] for r in results]
    lines.append("| **Total (s)** | " + " | ".join(f"**{v:.2f}**" for v in tot) + f" | **{statistics.mean(tot):.2f}** |")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--days", type=int, default=140)
    ap.add_argument("--alerts", type=int, default=3)
    args = ap.parse_args(argv)
    with tempfile.TemporaryDirectory() as tmp:
        eng, factory, db = build_world(args.seed, args.days, Path(tmp))
        try:
            todo = db.scalars(select(Alert).where(Alert.status == "open").order_by(Alert.id)).all()[:args.alerts]
            results = []
            for a in todo:
                course = db.get(Course, a.course_id)
                r = profile_alert(db, factory, a)
                r["course"] = course.name
                results.append(r)
                print(f"{course.name}: {r['total']:.2f} s, specs {r['n_specs']}, statuses {r['statuses']}, "
                      f"stopped by clock {r['stopped_by_clock']}, ranked {[h[:8] for h in r['ranked']]}")
            print()
            print("Courses: " + ", ".join(r["course"] for r in results))
            print(table(results))
        finally:
            db.close()
            eng.dispose()


if __name__ == "__main__":
    main()
