"""Build the demo database (Phase 13): seed, run 20 simulated weeks, and generate one planner run per
open alert so the demo starts with plans waiting for a trainer.

The planner runs use the demo nonce (strategist.demo_nonce), so with LLM_DEMO_MODE=true a trainer who
clicks "Generate plans" again on the same course and sim day replays the cached strategies for 0 tokens.
Works on whatever DATABASE_URL points at: the SQLite dev file or Postgres (Neon) on the server.

PowerShell, from backend/:
    python -m scripts.make_demo_db                    # seed 42, 20 weeks, into DATABASE_URL
    python -m scripts.make_demo_db --seed 7 --weeks 24
    python -m scripts.make_demo_db --no-plans         # skip the planner runs (no LLM needed at all)
"""

from __future__ import annotations

import argparse
import sys
import time

from sqlalchemy import func, select

from app.config import get_settings
from app.database import Base, SessionLocal, engine, ensure_columns
from app.llm.strategist import demo_nonce, run_planner
from app.models import Alert, AuditLog, LLMCall, Plan, PlannerRun
from app.services.planner_runs import start_run
from app.simulator.clock import get_sim_now
from app.simulator.engine import advance
from app.simulator.seed import seed_database

PLANNABLE = ("open", "rejected", "no_valid_plans")


def build(seed: int, weeks: int, plans: bool, call=None, db_factory=SessionLocal, log=print) -> dict:
    started = time.perf_counter()
    with db_factory() as db:
        seed_database(db, seed, reset=True)
        db.add(AuditLog(actor="simulator", action="reset", details={"seed": seed, "demo": True},
                        sim_time=get_sim_now(db)))
        db.commit()
        log(f"Seeded with seed {seed}.")
        left = weeks * 7
        while left > 0:
            step = min(28, left)
            advance(db, step)
            db.commit()
            left -= step
        now = get_sim_now(db)
        log(f"Advanced {weeks} weeks to {now:%a %d %b %Y}.")
        runs = []
        if plans:
            if call is None:
                from app.llm.router import call as router_call
                call = router_call
            for alert in db.scalars(select(Alert).where(Alert.status.in_(PLANNABLE)).order_by(Alert.id)).all():
                run = start_run(db, alert.id)
                run_planner(db, run.id, call, nonce=demo_nonce(alert.course_id, now))
                db.commit()
                db.refresh(alert)
                runs.append(run.id)
                log(f"  Planner run {run.id} for alert {alert.id}: {alert.status}, {run.n_plans_valid} valid plans, "
                    f"{run.total_tokens} strategist tokens.")
        out = {"seed": seed, "weeks": weeks, "now": now.isoformat(),
               "alerts": db.scalar(select(func.count()).select_from(Alert)),
               "plans_ready": db.scalar(select(func.count()).select_from(Alert).where(Alert.status == "plans_ready")),
               "runs": len(runs), "plans": db.scalar(select(func.count()).select_from(Plan)),
               "llm_calls": db.scalar(select(func.count()).select_from(LLMCall)),
               "fallback_runs": sum(1 for r in db.scalars(select(PlannerRun).where(PlannerRun.id.in_(runs)))
                                    if any(x.get("source") == "fallback" for x in (r.details or {}).get("rounds", []))),
               "seconds": round(time.perf_counter() - started, 1)}
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Build the demo database.")
    ap.add_argument("--seed", type=int, default=get_settings().SEED)
    ap.add_argument("--weeks", type=int, default=20)
    ap.add_argument("--no-plans", action="store_true", help="do not run the planner")
    args = ap.parse_args(argv)
    Base.metadata.create_all(engine)
    ensure_columns(engine)
    print(f"Database: {engine.url.render_as_string(hide_password=True)}")
    out = build(args.seed, args.weeks, not args.no_plans)
    print(f"Done in {out['seconds']} s: {out['alerts']} alerts, {out['plans_ready']} with plans ready, "
          f"{out['runs']} planner runs ({out['fallback_runs']} used the rule-based strategies), "
          f"{out['llm_calls']} LLM calls logged.")
    if out["fallback_runs"]:
        print("No LLM answered, so the rule-based strategies were used. Set GROQ_API_KEY to cache real AI runs.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
