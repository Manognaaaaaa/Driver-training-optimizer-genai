"""Audit log views (Phase 12): filtered list, CSV export, and a planner run as a timeline."""

from __future__ import annotations

import csv
import io
import json
from collections import Counter
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Alert, AuditLog, Course, LLMCall, PlannerRun
from app.services.errors import not_found
from app.services.planner_runs import run_view

CSV_LIMIT = 20000


def _filtered(actor: str | None, action: str | None, entity_type: str | None, entity_id: int | None,
              start: date | None, end: date | None):
    stmt = select(AuditLog)
    if actor:
        stmt = stmt.where(AuditLog.actor == actor)
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if entity_type:
        stmt = stmt.where(AuditLog.entity_type == entity_type)
    if entity_id is not None:
        stmt = stmt.where(AuditLog.entity_id == entity_id)
    if start:
        stmt = stmt.where(AuditLog.sim_time >= datetime.combine(start, datetime.min.time()))
    if end:
        stmt = stmt.where(AuditLog.sim_time < datetime.combine(end + timedelta(days=1), datetime.min.time()))
    return stmt


def row_out(r: AuditLog) -> dict[str, Any]:
    return {"id": r.id, "actor": r.actor, "action": r.action, "entity_type": r.entity_type, "entity_id": r.entity_id,
            "details": r.details or {}, "sim_time": r.sim_time, "created_at": r.created_at}


def list_audit(db: Session, limit: int, offset: int, **filters: Any) -> dict[str, Any]:
    stmt = _filtered(**filters)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.order_by(AuditLog.id.desc()).limit(limit).offset(offset)).all()
    return {"items": [row_out(r) for r in rows], "total": total, "limit": limit, "offset": offset}


def facets(db: Session) -> dict[str, list[str]]:
    """The values each filter can take, for the dropdowns."""
    def distinct(col):
        return sorted(v for v in db.scalars(select(col).distinct()) if v)
    return {"actors": distinct(AuditLog.actor), "actions": distinct(AuditLog.action),
            "entity_types": distinct(AuditLog.entity_type)}


def audit_csv(db: Session, **filters: Any) -> str:
    rows = db.scalars(_filtered(**filters).order_by(AuditLog.id.desc()).limit(CSV_LIMIT)).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["id", "sim_time", "created_at", "actor", "action", "entity_type", "entity_id", "details"])
    for r in rows:
        w.writerow([r.id, r.sim_time.isoformat() if r.sim_time else "", r.created_at.isoformat(), r.actor, r.action,
                    r.entity_type or "", r.entity_id if r.entity_id is not None else "",
                    json.dumps(r.details or {}, default=str, sort_keys=True)])
    return buf.getvalue()


# ---- planner run timeline ------------------------------------------------------------------------

def _step(key: str, title: str, summary: str, at: datetime | None = None, state: str = "done",
          details: dict[str, Any] | None = None) -> dict[str, Any]:
    return {"key": key, "title": title, "summary": summary, "at": at, "state": state, "details": details or {}}


def run_timeline(db: Session, run_id: int) -> dict[str, Any]:
    run = db.get(PlannerRun, run_id)
    if run is None:
        raise not_found("Planner run")
    view = run_view(db, run_id, with_actions=False)
    alert = db.get(Alert, run.alert_id)
    course = db.get(Course, alert.course_id) if alert else None
    details = run.details or {}
    audits = db.scalars(select(AuditLog).where(
        ((AuditLog.entity_type == "planner_run") & (AuditLog.entity_id == run.id)) |
        ((AuditLog.entity_type == "alert") & (AuditLog.entity_id == run.alert_id))).order_by(AuditLog.id)).all()
    started = next((a for a in audits if a.action == "planner_run_started"), None)
    t0 = started.sim_time if started else None
    calls = db.execute(select(LLMCall.task, LLMCall.provider, LLMCall.status, LLMCall.input_tokens,
                              LLMCall.output_tokens, LLMCall.prompt_version)
                       .where(LLMCall.related_type == "planner_run", LLMCall.related_id == run.id)
                       .order_by(LLMCall.id)).all()
    steps = []

    opened = [a for a in audits if a.action == "alert_opened" and (started is None or a.id < started.id)]
    if opened:
        a = opened[-1]
        d = a.details or {}
        steps.append(_step("alert_opened", "Alert opened",
                           f"{course.name if course else 'Course'}: {d.get('risk_level', '?')} risk, "
                           f"{(d.get('shortfall_type') or '').replace('_', ' ')}; forecast {d.get('projected')} of "
                           f"{d.get('target')}.", a.sim_time, details=d))

    trace = view["trace"]
    r1 = next((t for t in trace if t.get("round") == 1), {})
    steps.append(_step("digest", "Planning started: impact digest built",
                       "Counts only, no names, ids or nationality, sent to the strategist.", t0,
                       details={k: r1[k] for k in ("digest_tokens",) if k in r1}))

    strat = [c for c in calls if c.task == "strategist"]
    r1_specs = next((r["specs"] for r in view["rounds"] if r["round"] == 1), [])
    c1 = strat[0] if strat else None
    source = r1.get("source") or (r1_specs[0]["source"] if r1_specs else None)
    steps.append(_step(
        "round1", "LLM round 1: strategies proposed",
        (f"{len(r1_specs)} strategies from {'the LLM' if source == 'llm' else 'the rule-based fallback'}; "
         f"{sum(1 for s in r1_specs if s['is_valid'])} valid, {sum(1 for s in r1_specs if s['is_duplicate'])} "
         f"near duplicates.") + (f" {c1.input_tokens + c1.output_tokens} tokens ({c1.provider})." if c1 else ""),
        t0, "done" if source == "llm" else "warn",
        details={"tokens": (c1.input_tokens + c1.output_tokens) if c1 else 0, "provider": c1.provider if c1 else None,
                 "status": c1.status if c1 else None, "strategies": [s["spec"].get("name") for s in r1_specs if s["spec"]],
                 "error": r1.get("error")}))

    solved = [s for s in r1_specs if s.get("plan")]
    ok = [s for s in solved if s["plan"]["is_valid"]]
    steps.append(_step(
        "solver", "Solver and constraint checker",
        f"{len(solved)} strategies solved; {len(ok)} plans passed every rule"
        + (f", {len(solved) - len(ok)} empty or refused." if len(solved) > len(ok) else "."), t0,
        details={"plans": [{"strategy": s["spec"].get("name"), "status": s["plan"]["solver_status"],
                            "valid": s["plan"]["is_valid"], "actions": s["plan"]["n_actions"],
                            "seconds": s["plan"]["seconds"]} for s in solved]}))

    reviewer = details.get("reviewer")
    if reviewer:
        flags = reviewer.get("flags") or []
        steps.append(_step(
            "reviewer", "Reviewer agent",
            f"{len(flags)} flags; " + ("sent back to the strategist with a note." if reviewer.get("send_back")
                                       else "no send-back.")
            + (" It changed the final top 3." if reviewer.get("changed_outcome") else ""),
            t0, "warn" if any(f.get("severity") == "high" for f in flags) else "done", details=reviewer))

    r2 = next((t for t in trace if t.get("round") == 2), None)
    r2_specs = next((r["specs"] for r in view["rounds"] if r["round"] == 2), [])
    if r2 is not None:
        c2 = strat[1] if len(strat) > 1 else None
        kept = sum(1 for s in r1_specs if s["status"] == "kept")
        replaced = sum(1 for s in r1_specs if s["status"] in ("replaced", "dropped"))
        steps.append(_step(
            "round2", "LLM round 2: refine after seeing the scores",
            f"Kept {kept}, replaced {replaced}, {len(r2_specs)} new strategies."
            + (f" {c2.input_tokens + c2.output_tokens} tokens." if c2 else "")
            + (" Kept round 1 as is." if r2.get("kept_round1") else ""), t0,
            details={"tokens": (c2.input_tokens + c2.output_tokens) if c2 else 0, "error": r2.get("error"),
                     "new": [s["spec"].get("name") for s in r2_specs if s["spec"]]}))
    else:
        steps.append(_step("round2", "LLM round 2: refine", "No refine round.", t0, "skip"))

    ranking = view.get("ranking")
    if ranking:
        picked = ranking.get("picked") or []
        steps.append(_step("ranking", "Pareto ranking",
                           f"{ranking.get('candidates', 0)} candidate plans; kept {len(picked)}: "
                           + ", ".join(p.get("tag") or "?" for p in picked) + ".", t0, details=ranking))
    explainer = view.get("explainer")
    if explainer:
        src = explainer.get("source")
        steps.append(_step("explainer", "Alert message written",
                           ("Written by the AI and checked against the fact sheet" if src == "llm"
                            else "Standard template used") + f" ({explainer.get('attempts', 0)} AI attempts).",
                           t0, "done" if src == "llm" else "warn", details=explainer))
    outcome = view.get("outcome") or {}
    if run.status == "failed":
        steps.append(_step("outcome", "Run failed", run.error or "", t0, "warn"))
    elif outcome:
        steps.append(_step("outcome", "Plans ready" if outcome.get("status") == "plans_ready" else "No valid plans",
                           outcome.get("reason") or f"{outcome.get('valid_plans', 0)} valid plans, "
                                                    f"{outcome.get('ranked', 0)} shown to the trainer.", t0,
                           "done" if outcome.get("status") == "plans_ready" else "warn"))

    decisions = [a for a in audits if a.action in ("alert_status_changed",) and started and a.id > started.id
                 and (a.details or {}).get("new") in ("approved", "rejected")]
    plan_audits = db.scalars(select(AuditLog).where(
        AuditLog.action.in_(("plan_approved", "plan_rejected", "plans_rejected_all")),
        AuditLog.id > (started.id if started else 0)).order_by(AuditLog.id)).all()
    mine = [a for a in plan_audits if (a.details or {}).get("alert_id") == run.alert_id or
            (a.entity_type == "alert" and a.entity_id == run.alert_id)]
    for a in mine:
        d = a.details or {}
        if a.action == "plan_approved":
            text = (f"A trainer approved \"{d.get('tag')}\": {d.get('sessions_created', 0)} new sessions, "
                    f"{d.get('bookings', 0)} bookings, {d.get('moves', 0)} moves.")
        elif a.action == "plan_rejected":
            text = f"A trainer rejected \"{d.get('tag')}\": {d.get('reason', '')}"
        else:
            text = f"A trainer rejected all plans: {d.get('reason', '')}"
        steps.append(_step("decision", "Decision", text, a.sim_time, details=d))
    if not mine and not decisions and outcome.get("status") == "plans_ready":
        steps.append(_step("decision", "Decision", "Waiting for a trainer.", None, "pending"))

    tokens = Counter()
    for c in calls:
        tokens[c.task] += c.input_tokens + c.output_tokens
    return {"run_id": run.id, "alert_id": run.alert_id, "course": course.name if course else None,
            "status": run.status, "total_tokens": run.total_tokens, "duration_ms": run.duration_ms,
            "llm_calls": len(calls), "tokens_by_task": dict(tokens), "steps": steps}
