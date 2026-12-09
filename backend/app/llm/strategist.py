"""Strategist agent: the LLM proposes strategy specs, the solver turns each into a plan, and the LLM
refines the set once after seeing the scores (at most 2 rounds, so at most 2 LLM calls per run).

Round 1: digest -> 5 specs. Each is validated with StrategySpec; invalid ones are stored and dropped,
near duplicates (same lever set, normalised weights within L1 0.15) are stored and not solved.
Each remaining spec is solved with its own seed, and greedy runs once as a baseline.
Round 2: digest + specs + score table -> keep some, replace some. Replacements are validated,
deduplicated against the kept specs, and solved. Plans of replaced or dropped specs are superseded.

After the rounds (Phase 9): the valid plans are ranked (services/ranking.rank_run, up to 3 tagged picks),
the explainer writes the alert message (llm/explainer.py), and only then is the alert plans_ready.

Fallbacks: round 1 fails -> the built-in specs (source "fallback") and no round 2. Round 2 fails ->
round 1 stands. Every plan was re-checked by check_plan in solver.result.finish (rule 4).

The LLM sees counts and rates only (rules 2 and 3). It never writes: this module stores what the
LLM proposed and what the solver produced, and audits each step (rule 9).
"""

from __future__ import annotations

import hashlib
import json
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.live.bus import alert_changed, publish_after_commit
from app.llm.base import ChatMessage, LLMError, LLMRequest, LLMResult
from app.llm import reviewer
from app.llm.explainer import explain_alert
from app.llm.prompts import load_prompt, prompt_version
from app.llm.schemas import RefineReply, StrategiesReply
from app.llm.schemas import StrategySpec as Spec
from app.models import Alert, LLMCall, PlannerRun
from app.models import Plan as PlanRow
from app.models import StrategySpec as SpecRow
from app.services import audit
from app.services.common import sim_now
from app.services.impact_digest import build_digest
from app.services.ranking import rank_run
from app.simulator.llm_text import clean_text
from app.solver.candidates import Candidates, build_candidates
from app.solver.cp_model import Search, finish_search, search
from app.solver.greedy import greedy
from app.solver.result import SolverResult
from app.solver.showup import ShowUpModel, build_showup
from app.solver.specs import EVAL_SPECS

TASK = "strategist"
ROUND1, ROUND2 = ("strategist", 2), ("strategist_refine", 2)
ROUND2_REVIEWED = ("strategist_refine", 3)      # Phase 12: adds the reviewer note
TEMPERATURE = 0.8
MAX_TOKENS = 4000          # Groq counts reasoning tokens against this
N_SPECS = 5
DUPLICATE_L1 = 0.15
NAME_MAX = 40

LLMCallFn = Callable[[LLMRequest], LLMResult]


# ---- small helpers ----------------------------------------------------------------------------

def weight_distance(a: Spec, b: Spec) -> float:
    wa, wb = a.weights.normalised(), b.weights.normalised()
    return sum(abs(getattr(wa, k) - getattr(wb, k)) for k in type(wa).model_fields)


def near_duplicate(a: Spec, b: Spec) -> bool:
    return set(a.levers) == set(b.levers) and weight_distance(a, b) < DUPLICATE_L1


def plan_hash(actions: list[dict[str, Any]]) -> str:
    return hashlib.sha256(json.dumps(actions, sort_keys=True, default=str).encode()).hexdigest()


def compact(data: Any) -> str:
    return json.dumps(data, separators=(",", ":"), ensure_ascii=False)


def _error_text(exc: ValidationError) -> str:
    first = exc.errors()[0]
    where = ".".join(str(p) for p in first.get("loc", ())) or "spec"
    return f"{where}: {first.get('msg', 'invalid value')}"[:300]


@dataclass
class Solved:
    spec_row: SpecRow
    spec: Spec
    plan_row: PlanRow
    result: SolverResult


@dataclass
class Run:
    """Everything one planner run needs, built once."""
    db: Session
    run: PlannerRun
    alert: Alert
    now: datetime
    candidates: Candidates
    showup: ShowUpModel
    digest: dict[str, Any]
    call: LLMCallFn
    started: float
    trace: dict[str, Any] = field(default_factory=lambda: {"rounds": [], "progress": {}})
    tokens: int = 0
    llm_calls: int = 0
    used_names: set[str] = field(default_factory=set)
    seen_call_ids: set[int] = field(default_factory=set)
    nonce: str | None = None            # Phase 13: a fixed nonce lets evaluations and the demo DB replay

    # -- progress and trace --
    def save(self, **progress: Any) -> None:
        if progress:
            self.trace["progress"] = {**self.trace.get("progress", {}), **progress}
        self.run.details = json.loads(json.dumps(self.trace, default=str))   # a new object, so it is saved
        self.run.total_tokens = self.tokens
        prog = self.trace.get("progress", {})
        publish_after_commit(self.db, "planner_progress", run_id=self.run.id, alert_id=self.run.alert_id,
                             status=self.run.status, stage=prog.get("stage"), solved=prog.get("solved"),
                             total=prog.get("total"))
        self.db.commit()

    def new_call_ids(self) -> list[int]:
        ids = set(self.db.scalars(select(LLMCall.id).where(LLMCall.related_type == "planner_run",
                                                           LLMCall.related_id == self.run.id)))
        fresh = sorted(ids - self.seen_call_ids)
        self.seen_call_ids |= ids
        return fresh

    def unique_name(self, name: str) -> str:
        base = (name or "Strategy").strip()[:NAME_MAX] or "Strategy"
        out, n = base, 2
        while out.lower() in self.used_names:
            suffix = f" {n}"
            out = base[:NAME_MAX - len(suffix)] + suffix
            n += 1
        self.used_names.add(out.lower())
        return out


# ---- LLM calls --------------------------------------------------------------------------------

REFINE_DIGEST_KEYS = ("course", "target", "attended", "gap", "forecast", "max_useful_gain", "drivers",
                      "levers_possible")


def _ask(r: Run, which: tuple[str, int], schema, user: dict[str, Any],
         effort: str | None = None) -> tuple[Any, dict[str, Any]]:
    name, version = which
    request = LLMRequest(
        task=TASK,
        messages=[ChatMessage(role="system", content=load_prompt(name, version)),
                  ChatMessage(role="user", content=compact(user))],
        response_schema=schema, prompt_version=prompt_version(name, version), temperature=TEMPERATURE,
        max_tokens=MAX_TOKENS, cache_policy="use",
        sample_nonce=r.nonce or f"run:{r.run.id}:{r.run.created_at.isoformat() if r.run.created_at else ''}",
        related_type="planner_run", related_id=r.run.id, reasoning_effort=effort,
    )
    r.llm_calls += 1
    try:
        result = r.call(request)
    except LLMError as exc:
        return None, {"prompt_version": request.prompt_version, "error": str(exc)[:300],
                      "llm_call_ids": r.new_call_ids()}
    used = result.input_tokens + result.output_tokens
    r.tokens += used
    return result.parsed, {"prompt_version": request.prompt_version, "provider": result.provider,
                           "model": result.model, "cache_hit": result.cache_hit, "tokens": used,
                           "input_tokens": result.input_tokens, "output_tokens": result.output_tokens,
                           "latency_ms": result.latency_ms, "llm_call_ids": r.new_call_ids()}


# ---- storing and solving ----------------------------------------------------------------------

def _store_spec(r: Run, round_no: int, index: int, raw: dict[str, Any], source: str) -> tuple[SpecRow, Spec | None]:
    """Validate one spec dict and store it. Returns the row and the spec (None if invalid)."""
    data = {k: v for k, v in raw.items() if k not in ("reason", "replaces")}
    for key in ("name", "rationale"):          # models like non-breaking hyphens and curly quotes
        if isinstance(data.get(key), str):
            data[key] = clean_text(data[key])
    try:
        spec = Spec.model_validate(data)
    except ValidationError as exc:
        row = SpecRow(run_id=r.run.id, round=round_no, index=index, spec=json.loads(json.dumps(data, default=str)),
                      is_valid=False, is_duplicate=False, source=source, status="invalid", note=_error_text(exc))
        r.db.add(row)
        r.db.flush()
        return row, None
    spec = spec.model_copy(update={"name": r.unique_name(spec.name)})
    row = SpecRow(run_id=r.run.id, round=round_no, index=index, spec=spec.model_dump(mode="json"), is_valid=True,
                  is_duplicate=False, source=source, status="active",
                  note=clean_text(str(raw["reason"]))[:300] if raw.get("reason") else None)
    r.db.add(row)
    r.db.flush()
    return row, spec


def _mark_duplicates(pending: list[tuple[SpecRow, Spec]], against: list[Spec]) -> list[tuple[SpecRow, Spec]]:
    keep: list[tuple[SpecRow, Spec]] = []
    pool = list(against)
    for row, spec in pending:
        twin = next((s for s in pool if near_duplicate(spec, s)), None)
        if twin is not None:
            row.is_duplicate = True
            row.status = "duplicate"
            row.note = f"Near copy of '{twin.name}' (same levers, similar weights)."
            continue
        keep.append((row, spec))
        pool.append(spec)
    return keep


def _store_plan(r: Run, result: SolverResult, source: str, spec_row: SpecRow | None, seed: int | None) -> PlanRow:
    actions = [a.model_dump(mode="json") for a in result.plan.actions]
    row = PlanRow(
        run_id=r.run.id, spec_id=spec_row.id if spec_row else None, source=source, actions=actions,
        plan_hash=plan_hash(actions), is_valid=bool(actions) and result.check.is_valid,
        violations=[v.model_dump(mode="json") for v in result.check.violations] if actions else [],
        scores=result.scores,
        solver_stats={**result.stats, "status": result.status, "reason": result.reason, "seed": seed,
                      "solver_gain": result.solver_gain, **({"rejected": result.extra} if result.extra else {})},
        status="proposed")
    r.db.add(row)
    r.db.flush()
    return row


def search_all(candidates: Candidates, alert_id: int, specs: list[tuple[int, Spec]]) -> list[Search]:
    """CP-SAT search for every (seed, spec) at once in threads. Each search is pure and single-worker,
    so the results are the same as one after the other, in the same order."""
    threads = max(1, min(get_settings().SOLVER_THREADS, len(specs)))
    if threads == 1:
        return [search(candidates, alert_id, spec, seed=seed) for seed, spec in specs]
    with ThreadPoolExecutor(max_workers=threads, thread_name_prefix="cp-sat") as pool:
        return list(pool.map(lambda t: search(candidates, alert_id, t[1], seed=t[0]), specs))


def _solve_all(r: Run, round_no: int, todo: list[tuple[SpecRow, Spec]], done_before: int, total: int) -> list[Solved]:
    seeds = [r.run.id * 100 + round_no * 10 + row.index for row, _ in todo]
    found = search_all(r.candidates, r.alert.id, [(seed, spec) for seed, (_, spec) in zip(seeds, todo)])
    out: list[Solved] = []
    # The checker, scoring and storage use the database, so they stay on this thread, in spec order.
    for i, ((row, spec), seed, s) in enumerate(zip(todo, seeds, found)):
        result = finish_search(r.db, r.alert, r.candidates, s, r.showup)
        out.append(Solved(row, spec, _store_plan(r, result, "solver", row, seed), result))
        r.save(stage="solving", round=round_no, solved=done_before + i + 1, total=total)
    return out


def _score_row(s: Solved) -> dict[str, Any]:
    sc = s.result.scores
    return {"name": s.spec.name, "gain": round(sc["expected_gain"], 1), "p_hit_after": round(sc["p_hit_after"], 2),
            "moves": sc["n_moves"], "new_sessions": sc["n_new_sessions"], "fairness_gap": sc["fairness_gap"],
            "valid": s.plan_row.is_valid if s.plan_row.actions else None}


# ---- the run ----------------------------------------------------------------------------------

def _round1(r: Run) -> tuple[list[Solved], bool]:
    """Returns the solved specs and whether the LLM answered (False means fallback specs)."""
    r.save(stage="asking", round=1, solved=0, total=0)
    reply, info = _ask(r, ROUND1, StrategiesReply, r.digest)
    source = "llm"
    raw = reply.strategies[:N_SPECS * 2] if reply else []
    info["returned"] = len(reply.strategies) if reply else 0
    if not raw:
        source = "fallback"
        raw = [s.model_dump(mode="json") for s in EVAL_SPECS]
        info["fallback"] = True
    rows = [_store_spec(r, 1, i, d, source) for i, d in enumerate(raw)]
    valid = [(row, spec) for row, spec in rows if spec is not None]
    if not valid and source == "llm":          # every spec was invalid: fall back rather than return nothing
        source = "fallback"
        info["fallback"] = True
        valid = [(row, spec) for row, spec in
                 (_store_spec(r, 1, len(rows) + i, s.model_dump(mode="json"), source) for i, s in enumerate(EVAL_SPECS))]
    active = _mark_duplicates(valid, [])
    info.update(source=source, valid=len(valid), invalid=sum(1 for _, s in rows if s is None),
                duplicates=len(valid) - len(active), solved=len(active))
    r.trace["rounds"].append({"round": 1, **info})
    audit.record(r.db, "strategies_generated", "planner_run", r.run.id, actor="agent" if source == "llm" else "system",
                 round=1, source=source, specs=len(rows), valid=len(valid), duplicates=len(valid) - len(active),
                 tokens=info.get("tokens", 0), error=info.get("error"))
    r.save(stage="solving", round=1, solved=0, total=len(active) + 1)
    solved = _solve_all(r, 1, active, 0, len(active) + 1)
    g = greedy(r.db, r.alert, r.candidates, r.showup, r.now)
    _store_plan(r, g, "greedy", None, None)
    r.save(stage="solving", round=1, solved=len(active) + 1, total=len(active) + 1)
    audit.record(r.db, "plans_solved", "planner_run", r.run.id, actor="system", round=1,
                 plans=len(solved) + 1, valid=sum(1 for s in solved if s.plan_row.is_valid) + int(bool(g.plan.actions)
                                                                                                 and g.check.is_valid))
    return solved, source == "llm"


def _round2(r: Run, solved: list[Solved], reviewer_note: str | None = None) -> list[Solved]:
    r.save(stage="refining", round=2, solved=0, total=0)
    # Round 2 judges results, so it gets the short digest and low reasoning effort (keeps a run near 7,000 tokens).
    user = {"digest": {k: r.digest[k] for k in REFINE_DIGEST_KEYS},
            "strategies": [s.spec.model_dump(mode="json", exclude={"rationale"}) for s in solved],
            "results": [_score_row(s) for s in solved]}
    if reviewer_note:
        user["reviewer_note"] = reviewer_note
    reply, info = _ask(r, ROUND2_REVIEWED if reviewer_note else ROUND2, RefineReply, user, effort="low")
    if reply is None:
        info["kept_round1"] = True
        r.trace["rounds"].append({"round": 2, **info})
        audit.record(r.db, "strategies_refined", "planner_run", r.run.id, actor="system", round=2,
                     error=info.get("error"), kept_round1=True)
        r.save()
        return []

    by_name = {s.spec.name.lower(): s for s in solved}
    kept = {n.strip().lower() for n in reply.keep if n.strip().lower() in by_name}
    unknown = [n for n in reply.keep if n.strip().lower() not in by_name]
    room = max(0, N_SPECS - len(kept))
    replacements = reply.replace[:room]
    trimmed = len(reply.replace) - len(replacements)
    replaced_names = {str(d.get("replaces") or "").strip().lower() for d in replacements} - kept - {""}

    changes = []
    for s in solved:
        key = s.spec.name.lower()
        if key in kept:
            s.spec_row.status = "kept"
        else:
            s.spec_row.status = "replaced" if key in replaced_names else "dropped"
            s.plan_row.status = "superseded"
        changes.append({"name": s.spec.name, "status": s.spec_row.status})

    base_index = 10
    rows = [_store_spec(r, 2, base_index + i, d, "llm") for i, d in enumerate(replacements)]
    valid = [(row, spec) for row, spec in rows if spec is not None]
    active = _mark_duplicates(valid, [s.spec for s in solved if s.spec_row.status == "kept"])
    reasons = [{"name": spec.name, "replaces": str(d.get("replaces") or ""), "reason": str(d.get("reason") or "")[:300]}
               for (row, spec), d in zip(rows, replacements) if spec is not None]
    info.update(kept=sorted(s.spec.name for s in solved if s.spec_row.status == "kept"), changes=changes,
                replacements=reasons, invalid=sum(1 for _, s in rows if s is None),
                duplicates=len(valid) - len(active), trimmed=trimmed, unknown_keep=unknown, solved=len(active))
    r.trace["rounds"].append({"round": 2, **info})
    audit.record(r.db, "strategies_refined", "planner_run", r.run.id, actor="agent", round=2,
                 kept=len(kept), replaced=len(replacements), invalid=info["invalid"], duplicates=info["duplicates"],
                 tokens=info.get("tokens", 0))
    r.save(stage="solving", round=2, solved=0, total=len(active))
    new = _solve_all(r, 2, active, 0, len(active))
    audit.record(r.db, "plans_solved", "planner_run", r.run.id, actor="system", round=2, plans=len(new),
                 valid=sum(1 for s in new if s.plan_row.is_valid))
    return new


def demo_nonce(course_id: int, now: datetime) -> str:
    """The fixed strategist nonce in demo mode: the same course on the same sim day replays the cached run.
    Course and date, not the alert id, so it survives a reset (Postgres does not reuse ids)."""
    return f"demo:{course_id}:{now.date().isoformat()}"


def run_planner(db: Session, run_id: int, call: LLMCallFn, nonce: str | None = None) -> PlannerRun:
    """Run the whole agent for one queued run. The caller owns the session and handles exceptions.

    `nonce` fixes the strategist's cache key (evaluation and the demo database). Left out, every run is
    sampled afresh, as in the live app (CLAUDE.md section 8)."""
    started = time.perf_counter()
    run = db.get(PlannerRun, run_id)
    alert = db.get(Alert, run.alert_id)
    now = sim_now(db)
    if nonce is None and get_settings().LLM_DEMO_MODE:
        nonce = demo_nonce(alert.course_id, now)
    run.status = "running"
    audit.record(db, "planner_run_started", "planner_run", run.id, actor="system", alert_id=alert.id)
    db.commit()

    showup = build_showup(db, now)
    candidates = build_candidates(db, alert, now, showup)
    digest = build_digest(db, alert, candidates, showup, now)
    r = Run(db, run, alert, now, candidates, showup, digest, call, started, nonce=nonce)
    r.save(stage="preparing", round=0, solved=0, total=0)

    solved, llm_ok = _round1(r)
    n_rounds = 1
    review = None
    if llm_ok and solved and reviewer.enabled():
        r.save(stage="reviewing", round=1)
        round1_plans = db.scalars(select(PlanRow).where(PlanRow.run_id == run.id)).all()
        review = reviewer.review(db, run, alert, digest, round1_plans, now, call, compact)
        if review is not None:
            review["llm_call_ids"] = r.new_call_ids()      # kept apart from the strategist's own calls
            r.trace["reviewer"] = review
            r.save()
    if llm_ok and solved:
        _round2(r, solved, review["note"] if review and review.get("send_back") else None)
        n_rounds = 2

    plans = db.scalars(select(PlanRow).where(PlanRow.run_id == run.id)).all()
    proposed_valid = [p for p in plans if p.status == "proposed" and p.is_valid]
    run.n_rounds = n_rounds
    run.n_specs = len(db.scalars(select(SpecRow.id).where(SpecRow.run_id == run.id)).all())
    run.n_plans_valid = len(proposed_valid)

    # Phase 9: rank, then explain the picks (pipeline steps 7 and 8).
    r.save(stage="ranking", round=n_rounds)
    selection = rank_run(db, run)
    r.trace["ranking"] = (run.details or {}).get("ranking")
    if review is not None:
        final = [p["plan_id"] for p in (r.trace["ranking"] or {}).get("picked", [])]
        review["final"] = final
        review["changed_outcome"] = reviewer.changed_outcome(review, final)
        audit.record(db, "reviewer_outcome", "planner_run", run.id, actor="system",
                     send_back=review.get("send_back", False), changed_outcome=review["changed_outcome"])
    if selection.picks:
        r.save(stage="explaining", round=n_rounds)
        explained = explain_alert(db, alert, run.id, call, now)
        # The explainer's tokens and calls are kept apart: run totals stay the strategist's (Phase 7 metrics).
        r.trace["explainer"] = {"source": explained.message["source"], "attempts": explained.attempts,
                                "tokens": explained.tokens, "llm_call_ids": explained.message["llm_call_ids"],
                                "error": explained.message["grounding"].get("error")}

    run.duration_ms = int((time.perf_counter() - started) * 1000)
    old = alert.status
    if selection.picks:
        alert.status = "plans_ready"
        r.trace["outcome"] = {"status": "plans_ready", "valid_plans": len(proposed_valid),
                              "ranked": len(selection.picks)}
    else:
        alert.status = "no_valid_plans"
        why = ("Scheduling cannot add completions for this course: the drivers left are already counted in the "
               "forecast." if digest["max_useful_gain"] <= 0 else
               "Every valid plan would add no completions." if proposed_valid else
               "No strategy produced a plan that passes every rule.")
        r.trace["outcome"] = {"status": "no_valid_plans", "reason": why}
        alert.details = {**(alert.details or {}), "no_valid_plans_reason": why}
    alert.updated_at = now
    run.status = "done"
    r.trace["llm_calls"] = r.llm_calls
    r.trace["progress"] = {"stage": "done", "round": n_rounds, "solved": len(plans), "total": len(plans)}
    audit.record(db, "alert_status_changed", "alert", alert.id, actor="system", old=old, new=alert.status,
                 run_id=run.id)
    alert_changed(db, alert, alert.status, notify=alert.status == "plans_ready")
    audit.record(db, "planner_run_finished", "planner_run", run.id, actor="system", rounds=n_rounds,
                 specs=run.n_specs, valid_plans=run.n_plans_valid, tokens=r.tokens, llm_calls=r.llm_calls,
                 duration_ms=run.duration_ms)
    r.save()
    return run


def execute_run(session_factory: Callable[[], Session], run_id: int, call: LLMCallFn) -> None:
    """Background entry point: its own session, and a failed run never leaves the alert stuck."""
    with session_factory() as db:
        try:
            run_planner(db, run_id, call)
        except Exception as exc:  # noqa: BLE001 - any failure must release the alert
            db.rollback()
            run = db.get(PlannerRun, run_id)
            if run is None:
                return
            run.status = "failed"
            run.error = f"{exc.__class__.__name__}: {exc}"[:500]
            alert = db.get(Alert, run.alert_id)
            if alert is not None and alert.status == "planning":
                alert.status = "open"
            audit.record(db, "planner_run_failed", "planner_run", run.id, actor="system", error=run.error)
            publish_after_commit(db, "planner_progress", run_id=run.id, alert_id=run.alert_id, status="failed",
                                 stage="failed", solved=None, total=None)
            if alert is not None:
                alert_changed(db, alert, "planner_failed")
            db.commit()
