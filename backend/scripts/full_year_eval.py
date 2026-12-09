"""Full-year evaluation (Phase 13): the whole system over a simulated year, per seed and per variant.

Variants (each on its own SQLite file under backend/eval/):
  a  no replanning: alerts open, nothing is approved
  b  greedy planner: the greedy plan is approved for every alert
  c  v2 pipeline: strategist + solver + checker + ranking + explainer, the rank 1 plan is approved
  d  v2 pipeline with the weekly reminder trial on (template reminder text: the simulated effect depends
     only on whether a reminder was sent, so this saves tokens without changing any number)

The loop follows the app's own rules: every simulated week the clock advances 7 days; then each alert
that can be planned (open, rejected, or no valid plans, retried at most every RETRY_WEEKS) is planned and
its plan approved through services.decisions.approve, which re-checks the plan (rule 4). An approved alert
stays locked until it resolves, as in the app.

Cheap repeats: the strategist gets a fixed nonce, and LLM replies are shared through eval/llm_cache.db.
With LLM_DEMO_MODE on (the default here), a repeat run replays from that cache for 0 tokens; a run cut
short by a rate limit resumes from the cache.

PowerShell, from backend/:
    python -m scripts.full_year_eval                       # 5 seeds x 4 variants, writes docs/evaluation.md
    python -m scripts.full_year_eval --seeds 42 --variants a,b --no-llm
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.config import BACKEND_DIR, get_settings
from app.database import Base, make_engine
from app.llm.budget import TokenBudget, limits_from_settings
from app.llm.router import LLMRouter
from app.models import Alert, AuditLog, Course, LLMCache, LLMCall, PlannerRun
from app.models import Plan as PlanRow
from app.services import decisions, fairness, reminders
from app.services.errors import DomainError
from app.services.planner_runs import start_run
from app.services.tracking import all_facts
from app.simulator import rules
from app.simulator.clock import get_sim_now
from app.simulator.engine import advance
from app.simulator.seed import seed_database
from app.solver.greedy import greedy

EVAL_DIR = BACKEND_DIR / "eval"
DOCS_DIR = BACKEND_DIR.parent / "docs"
SEEDS = (42, 1, 2, 3, 4)
VARIANTS = ("a", "b", "c", "d")
VARIANT_NAMES = {"a": "No replanning", "b": "Greedy, auto-approve", "c": "v2 pipeline, approve rank 1",
                 "d": "v2 pipeline + reminders"}
PLANNABLE = ("open", "rejected", "no_valid_plans")
RETRY_WEEKS = 4
EVAL_PROVIDERS = "groq,gemini"        # no local Ollama: a missing local model must not count as an AI failure
V1 = {"tokens_per_alert": 65000, "plan_validity": 0.444}   # reported by the team for the old version, not rerun


@dataclass
class RunResult:
    seed: int
    variant: str
    llm: bool
    courses: list[dict[str, Any]] = field(default_factory=list)
    courses_hit: int = 0
    n_courses: int = 0
    completions: int = 0
    target: int = 0
    alerts: int = 0
    planner_runs: int = 0
    approvals: int = 0
    refused_stale: int = 0
    days_to_approval: float | None = None
    plans_produced: int = 0
    plans_valid: int = 0
    plan_validity: float | None = None
    tokens: int = 0
    tokens_per_alert: float | None = None
    latency_s_per_alert: float | None = None
    llm_calls: int = 0
    llm_failed: int = 0
    cache_hits: int = 0
    fallback_runs: int = 0
    fairness_max_ratio: float | None = None
    fairness_worst: str | None = None
    reminder_effect: dict[str, Any] | None = None
    wall_seconds: float = 0.0


# ---- patient token budget -------------------------------------------------------------------------

class DailyLimitReached(Exception):
    """The provider's daily token limit is used up: stop rather than mix fallback runs into the results."""


class PatientBudget(TokenBudget):
    """The app skips a provider whose per-minute budget is full (a trainer should not wait). An evaluation
    should rather wait: it sleeps until the minute window has room, and stops at the daily limit."""

    def before_call(self, provider: str, model: str, estimated_tokens: int):
        limits = self.limits.get(provider)
        if limits is None:
            return "ok"
        for _ in range(90):
            minute_used, day_used = self.used(provider, model)
            if limits.tpd and day_used + estimated_tokens > limits.tpd:
                raise DailyLimitReached(f"{provider} {model}: {day_used:,} of {limits.tpd:,} tokens used today")
            if not limits.tpm or minute_used + estimated_tokens <= limits.tpm:
                return "ok"
            time.sleep(2)
        return "skip"


# ---- the shared LLM cache --------------------------------------------------------------------------

def _cache_engine():
    EVAL_DIR.mkdir(exist_ok=True)
    eng = create_engine(f"sqlite:///{(EVAL_DIR / 'llm_cache.db').as_posix()}")
    LLMCache.__table__.create(eng, checkfirst=True)
    return eng


def copy_cache(src_engine, dst_engine) -> int:
    """Copy cache rows the destination does not have. Returns how many were copied."""
    with Session(src_engine) as src, Session(dst_engine) as dst:
        have = set(dst.scalars(select(LLMCache.key)))
        n = 0
        for row in src.scalars(select(LLMCache)):
            if row.key in have:
                continue
            dst.add(LLMCache(key=row.key, task=row.task, model=row.model, prompt_version=row.prompt_version,
                             response=row.response, created_at=row.created_at))
            n += 1
        dst.commit()
    return n


# ---- one run ---------------------------------------------------------------------------------------

def _router(factory, use_llm: bool, budget: TokenBudget, providers=None) -> LLMRouter | None:
    if not use_llm:
        return None
    settings = get_settings().model_copy(update={"LLM_DEMO_MODE": True, "LLM_CACHE_ENABLED": True,
                                                 "PROVIDER_ORDER": EVAL_PROVIDERS})
    if providers is None:
        from app.llm.providers import build_providers
        providers = build_providers(settings)
    return LLMRouter(providers, factory, settings, budget=budget)


def _no_llm_call(request):
    from app.llm.base import LLMError
    raise LLMError("unavailable", "evaluation run without an LLM")


def plan_greedy(db: Session, alert: Alert) -> int | None:
    """Variant b: a planner run whose only plan is the greedy one, ranked 1. Returns the plan id."""
    started = time.perf_counter()
    run = start_run(db, alert.id)
    result = greedy(db, alert)
    actions = [a.model_dump(mode="json") for a in result.plan.actions]
    from app.llm.strategist import plan_hash
    ok = bool(actions) and result.check.is_valid
    row = PlanRow(run_id=run.id, source="greedy", actions=actions, plan_hash=plan_hash(actions), is_valid=ok,
                  violations=[v.model_dump(mode="json") for v in result.check.violations] if actions else [],
                  scores=result.scores, solver_stats={**result.stats, "status": result.status},
                  status="proposed", rank=1 if ok else None, tag="Greedy" if ok else None)
    db.add(row)
    run.status, run.n_rounds, run.n_specs, run.n_plans_valid = "done", 0, 0, int(ok)
    run.duration_ms = int((time.perf_counter() - started) * 1000)
    alert.status = "plans_ready" if ok else "no_valid_plans"
    db.commit()
    return row.id if ok else None


def plan_v2(db: Session, alert: Alert, call, nonce: str) -> int | None:
    from app.llm.strategist import run_planner
    run = start_run(db, alert.id)
    run_planner(db, run.id, call, nonce=nonce)
    db.commit()
    top = db.scalars(select(PlanRow).where(PlanRow.run_id == run.id, PlanRow.rank == 1)).first()
    return top.id if top else None


def handle_alerts(db: Session, variant: str, seed: int, call, last_try: dict[int, datetime]) -> None:
    now = get_sim_now(db)
    for alert in db.scalars(select(Alert).where(Alert.status.in_(PLANNABLE)).order_by(Alert.id)).all():
        if alert.status != "open" and now - last_try.get(alert.id, datetime.min) < timedelta(weeks=RETRY_WEEKS):
            continue
        last_try[alert.id] = now
        if variant == "b":
            plan_id = plan_greedy(db, alert)
        else:
            plan_id = plan_v2(db, alert, call, f"eval:{seed}:{variant}:{alert.id}:{now.date().isoformat()}")
        if plan_id is None:
            continue
        try:
            decisions.approve(db, alert.id, plan_id)
        except DomainError:                     # the re-check refused it (plan_stale); recorded in the audit log
            db.rollback()


def year_end(db: Session) -> datetime:
    return datetime(rules.SIM_YEAR, 12, 31)


def simulate(db: Session, variant: str, seed: int, call, weeks: int | None) -> None:
    last_try: dict[int, datetime] = {}
    end = year_end(db) if weeks is None else get_sim_now(db) + timedelta(weeks=weeks)
    reminders_on = variant == "d"
    while get_sim_now(db) < end:
        days = min(7, (end - get_sim_now(db)).days)
        if days <= 0:
            break
        advance(db, days, reminders=reminders_on)
        db.commit()
        if variant != "a":
            handle_alerts(db, variant, seed, call, last_try)


def measure(db: Session, r: RunResult) -> RunResult:
    now = get_sim_now(db)
    facts = all_facts(db, now)
    r.courses = [{"code": f.code, "name": f.name, "target": f.target, "attended": f.attended,
                  "hit": f.attended >= f.target} for f in sorted(facts.values(), key=lambda f: f.code)]
    r.n_courses = len(r.courses)
    r.courses_hit = sum(c["hit"] for c in r.courses)
    r.completions = sum(c["attended"] for c in r.courses)
    r.target = sum(c["target"] for c in r.courses)
    alerts = db.scalars(select(Alert)).all()
    r.alerts = len(alerts)
    approved = db.execute(select(AuditLog.entity_id, AuditLog.sim_time, AuditLog.details)
                          .where(AuditLog.action == "plan_approved")).all()
    r.approvals = len(approved)
    r.refused_stale = db.scalar(select(func.count()).select_from(AuditLog)
                                .where(AuditLog.action == "plan_refused_stale")) or 0
    opened = {a.id: a.opened_at for a in alerts}
    waits = [(t - opened[d["alert_id"]]).total_seconds() / 86400 for _, t, d in approved
             if d and d.get("alert_id") in opened and t is not None]
    r.days_to_approval = round(statistics.mean(waits), 1) if waits else None

    runs = db.scalars(select(PlannerRun)).all()
    r.planner_runs = len(runs)
    plans = db.scalars(select(PlanRow)).all()
    produced = [p for p in plans if p.actions or (p.solver_stats or {}).get("status") == "invalid"]
    r.plans_produced = len(produced)
    r.plans_valid = sum(1 for p in produced if p.is_valid)
    r.plan_validity = round(r.plans_valid / r.plans_produced, 4) if produced else None
    calls = db.scalars(select(LLMCall)).all()
    r.llm_calls = len(calls)
    r.llm_failed = sum(1 for c in calls if c.status != "ok")
    r.cache_hits = sum(1 for c in calls if c.cache_hit)
    planner_calls = [c for c in calls if c.related_type in ("planner_run", "alert")]
    r.tokens = sum(c.input_tokens + c.output_tokens for c in planner_calls)
    planned_alerts = {run.alert_id for run in runs}
    r.tokens_per_alert = round(r.tokens / len(planned_alerts)) if planned_alerts and r.llm else None
    durations = [run.duration_ms for run in runs if run.duration_ms is not None]
    r.latency_s_per_alert = (round(sum(durations) / 1000 / len(planned_alerts), 1)
                             if planned_alerts and durations else None)
    r.fallback_runs = sum(1 for run in runs if any(x.get("source") == "fallback"
                                                   for x in (run.details or {}).get("rounds", [])))
    fair = fairness.evaluate(db, "approved")
    if fair["worst"]:
        r.fairness_max_ratio = round(fair["worst"]["ratio"], 2)
        r.fairness_worst = f"{fair['worst']['type']}"     # the group type only; names stay on the Fairness page
    if r.variant == "d":
        s = reminders.summary(db)
        r.reminder_effect = {"treatment": s["groups"]["treatment"]["show_up_rate"],
                             "control": s["groups"]["control"]["show_up_rate"],
                             "n_treatment": s["groups"]["treatment"]["finished"],
                             "n_control": s["groups"]["control"]["finished"], "difference": s["difference"]}
    return r


def run_one(seed: int, variant: str, use_llm: bool, budget: TokenBudget, weeks: int | None = None,
            providers=None, db_path: Path | None = None) -> RunResult:
    started = time.perf_counter()
    path = db_path or EVAL_DIR / f"{seed}_{variant}.db"
    path.parent.mkdir(exist_ok=True)
    if path.exists():
        path.unlink()
    eng = make_engine(f"sqlite:///{path.as_posix()}")
    Base.metadata.create_all(eng)
    cache = _cache_engine() if use_llm and variant in ("c", "d") else None
    if cache is not None:
        copy_cache(cache, eng)
    factory = sessionmaker(bind=eng, autoflush=False, expire_on_commit=False)
    router = _router(factory, use_llm and variant in ("c", "d"), budget, providers)
    call = router.call if router else _no_llm_call
    with factory() as db:
        seed_database(db, seed)
        db.commit()
        simulate(db, variant, seed, call, weeks)
        result = measure(db, RunResult(seed=seed, variant=variant, llm=router is not None))
    if cache is not None:
        copy_cache(eng, cache)
    eng.dispose()
    result.wall_seconds = round(time.perf_counter() - started, 1)
    return result


# ---- report ----------------------------------------------------------------------------------------

def _stat(values: list[float | None], fmt: str = "{:.1f}") -> str:
    v = [x for x in values if x is not None]
    if not v:
        return "-"
    mean, lo, hi = statistics.mean(v), min(v), max(v)
    return fmt.format(mean) if lo == hi else f"{fmt.format(mean)} ({fmt.format(lo)} to {fmt.format(hi)})"


def summary_rows(results: list[RunResult]) -> list[dict[str, str]]:
    rows = []
    for v in VARIANTS:
        rs = [r for r in results if r.variant == v]
        if not rs:
            continue
        pct = lambda x: None if x is None else 100 * x  # noqa: E731
        rows.append({
            "Variant": f"{v}) {VARIANT_NAMES[v]}",
            "Courses on target": _stat([r.courses_hit for r in rs]) + f" of {rs[0].n_courses}",
            "Completions / target": _stat([100 * r.completions / r.target for r in rs], "{:.1f}%"),
            "Alerts": _stat([r.alerts for r in rs]),
            "Days alert to approval": _stat([r.days_to_approval for r in rs]),
            "Valid plans": _stat([pct(r.plan_validity) for r in rs], "{:.1f}%"),
            "Tokens per alert": _stat([r.tokens_per_alert for r in rs], "{:,.0f}"),
            "Seconds per alert": _stat([r.latency_s_per_alert for r in rs]),
            "Max fairness ratio": _stat([r.fairness_max_ratio for r in rs], "{:.2f}"),
        })
    return rows


def md_table(rows: list[dict[str, str]]) -> str:
    if not rows:
        return ""
    keys = list(rows[0])
    out = ["| " + " | ".join(keys) + " |", "|" + "---|" * len(keys)]
    out += ["| " + " | ".join(str(r[k]) for k in keys) + " |" for r in rows]
    return "\n".join(out)


def svg_chart(results: list[RunResult], seed: int) -> str:
    """Grouped bars: completions per course per variant, with each course's target as a line."""
    rs = {r.variant: r for r in results if r.seed == seed}
    if not rs:
        return ""
    courses = next(iter(rs.values())).courses
    colors = {"a": "#9ca3af", "b": "#f59e0b", "c": "#6366f1", "d": "#10b981"}
    w, h, left, top, bottom = 900, 440, 60, 40, 100
    plot_w, plot_h = w - left - 20, h - top - bottom
    top_val = max(max(c["target"] for c in courses), max(c["attended"] for r in rs.values() for c in r.courses))
    top_val = int((top_val * 1.1) // 50 + 1) * 50
    y = lambda v: top + plot_h - plot_h * v / top_val  # noqa: E731
    group_w = plot_w / len(courses)
    bar_w = group_w * 0.8 / len(rs)
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" font-family="sans-serif" '
             f'font-size="12"><rect width="{w}" height="{h}" fill="white"/>',
             f'<text x="{left}" y="22" font-size="15" font-weight="bold">Completions vs target per course, '
             f'seed {seed}, full year</text>']
    for t in range(0, top_val + 1, 50):
        parts.append(f'<line x1="{left}" x2="{w - 20}" y1="{y(t):.1f}" y2="{y(t):.1f}" stroke="#e5e7eb"/>'
                     f'<text x="{left - 6}" y="{y(t) + 4:.1f}" text-anchor="end" fill="#6b7280">{t}</text>')
    for i, c in enumerate(courses):
        gx = left + i * group_w + group_w * 0.1
        for j, v in enumerate(sorted(rs)):
            att = next(x["attended"] for x in rs[v].courses if x["code"] == c["code"])
            x0 = gx + j * bar_w
            parts.append(f'<rect x="{x0:.1f}" y="{y(att):.1f}" width="{bar_w - 2:.1f}" '
                         f'height="{y(0) - y(att):.1f}" fill="{colors[v]}"><title>{VARIANT_NAMES[v]}: {att}'
                         f'</title></rect>')
        parts.append(f'<line x1="{gx - 4:.1f}" x2="{gx + group_w * 0.8 + 2:.1f}" y1="{y(c["target"]):.1f}" '
                     f'y2="{y(c["target"]):.1f}" stroke="#dc2626" stroke-width="2" stroke-dasharray="5 3"/>')
        parts.append(f'<text x="{gx + group_w * 0.4:.1f}" y="{h - bottom + 18}" text-anchor="middle">'
                     f'{c["name"]}</text>')
    lx = left
    for v in sorted(rs):
        parts.append(f'<rect x="{lx}" y="{h - 52}" width="12" height="12" fill="{colors[v]}"/>'
                     f'<text x="{lx + 16}" y="{h - 42}">{v}) {VARIANT_NAMES[v]}</text>')
        lx += 205
    parts.append(f'<line x1="{left}" x2="{left + 20}" y1="{h - 18}" y2="{h - 18}" stroke="#dc2626" stroke-width="2" '
                 f'stroke-dasharray="5 3"/><text x="{left + 26}" y="{h - 14}">yearly target</text></svg>')
    return "\n".join(parts)


def course_rows(results: list[RunResult], seed: int) -> list[dict[str, str]]:
    rs = {r.variant: r for r in results if r.seed == seed}
    if not rs:
        return []
    rows = []
    for c in next(iter(rs.values())).courses:
        row = {"Course": c["name"], "Target": str(c["target"])}
        for v in sorted(rs):
            x = next(y for y in rs[v].courses if y["code"] == c["code"])
            row[f"{v})"] = f"{x['attended']}{' ✓' if x['hit'] else ''}"
        rows.append(row)
    return rows


def hit_counts(results: list[RunResult]) -> list[dict[str, str]]:
    """How many of the 5 seeds each course hit its target in, per variant."""
    by_course: dict[str, dict[str, int]] = {}
    for r in results:
        for c in r.courses:
            by_course.setdefault(c["name"], {}).setdefault(r.variant, 0)
            by_course[c["name"]][r.variant] += int(c["hit"])
    seeds = len({r.seed for r in results})
    return [{"Course": name, **{f"{v})": f"{n} of {seeds}" for v, n in sorted(d.items())}}
            for name, d in sorted(by_course.items())]


def report(results: list[RunResult], chart_seed: int = 42) -> str:
    """The generated part of docs/evaluation.md; also writes the chart."""
    images = DOCS_DIR / "images"
    images.mkdir(exist_ok=True)
    (images / f"completions_seed{chart_seed}.svg").write_text(svg_chart(results, chart_seed), encoding="utf-8")
    llm = {r.variant: r.llm for r in results}
    notes = [f"- {v}) ran {'with the LLM (Groq)' if on else 'without an LLM: rule-based strategies and template messages'}"
             for v, on in sorted(llm.items()) if v in ("c", "d")]
    return "\n\n".join([
        "### Across seeds (mean, with min to max)", md_table(summary_rows(results)), "\n".join(notes),
        "### Courses on target, by course (how many seeds)", md_table(hit_counts(results)),
        f"### Seed {chart_seed}, per course (completions at 31 Dec, ✓ = target met)",
        md_table(course_rows(results, chart_seed)),
    ])


def write_outputs(results: list[RunResult], out_json: Path) -> None:
    out_json.parent.mkdir(exist_ok=True)
    out_json.write_text(json.dumps([asdict(r) for r in results], indent=1, default=str), encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--seeds", default=",".join(map(str, SEEDS)))
    ap.add_argument("--variants", default=",".join(VARIANTS))
    ap.add_argument("--no-llm", action="store_true", help="runs c and d use the rule-based fallback")
    ap.add_argument("--weeks", type=int, default=None, help="stop after N weeks (default: the whole year)")
    ap.add_argument("--out", default=str(EVAL_DIR / "results.json"))
    ap.add_argument("--report", action="store_true", help="only print the tables and write the chart from --out")
    args = ap.parse_args(argv)
    if args.report:
        results = [RunResult(**d) for d in json.loads(Path(args.out).read_text())]
        print(report(results))
        return 0
    seeds = [int(s) for s in args.seeds.split(",")]
    variants = [v.strip() for v in args.variants.split(",")]
    budget = PatientBudget(limits_from_settings(get_settings()))
    out = Path(args.out)
    done: list[RunResult] = []
    if out.exists():          # keep earlier results for runs not repeated now
        keep = {(s, v) for s in seeds for v in variants}
        done = [RunResult(**d) for d in json.loads(out.read_text()) if (d["seed"], d["variant"]) not in keep]
    for seed in seeds:
        for v in variants:
            try:
                r = run_one(seed, v, not args.no_llm, budget, args.weeks)
            except DailyLimitReached as exc:
                print(f"Stopped at seed {seed} {v}: daily token limit reached ({exc}). Finished runs are saved and "
                      "every AI reply is cached: run the same command tomorrow to continue.", flush=True)
                print(md_table(summary_rows(done)))
                return 2
            done.append(r)
            write_outputs(done, out)
            print(f"seed {seed} {v}: {r.courses_hit}/{r.n_courses} on target, {r.completions}/{r.target}, "
                  f"{r.alerts} alerts, {r.approvals} approvals, valid {r.plan_validity}, tokens/alert "
                  f"{r.tokens_per_alert}, calls {r.llm_calls} (failed {r.llm_failed}, cached {r.cache_hits}), "
                  f"{r.wall_seconds}s", flush=True)
    print(md_table(summary_rows(done)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
