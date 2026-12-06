"""Planner runs for the API: start, read, list, metrics, and the guards around them.

Plans are shown to people with employee codes and readable session labels, never raw ids
(CLAUDE.md section 9). The strategist itself lives in app/llm/strategist.py.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from statistics import mean
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Alert, Course, Driver, LLMCall, PlannerRun, Room, Trainer, TrainingSession
from app.models import Plan as PlanRow
from app.models import StrategySpec as SpecRow
from app.services import audit
from app.services.common import sim_now
from app.services.constraints import when
from app.services.errors import conflict, not_found

ACTIVE = ("queued", "running")
STARTABLE = ("open", "rejected", "no_valid_plans", "plans_ready")


def active_run(db: Session) -> PlannerRun | None:
    return db.scalars(select(PlannerRun).where(PlannerRun.status.in_(ACTIVE)).order_by(PlannerRun.id)).first()


def ensure_no_active_run(db: Session, doing: str) -> None:
    run = active_run(db)
    if run is not None:
        raise conflict("planner_running", f"Plans are being generated right now. Wait for them to finish before you {doing}.")


def start_run(db: Session, alert_id: int) -> PlannerRun:
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise not_found("Alert")
    if alert.status not in STARTABLE:
        raise conflict("alert_not_plannable", f"This alert is {alert.status.replace('_', ' ')}, so plans cannot be "
                                              "generated for it.")
    ensure_no_active_run(db, "start another run")
    run = PlannerRun(alert_id=alert.id, status="queued", details={"rounds": [], "progress": {"stage": "queued"}})
    db.add(run)
    db.flush()
    old = alert.status
    alert.status = "planning"
    alert.updated_at = sim_now(db)
    audit.record(db, "planner_run_queued", "planner_run", run.id, actor="trainer", alert_id=alert.id)
    audit.record(db, "alert_status_changed", "alert", alert.id, actor="trainer", old=old, new="planning",
                 run_id=run.id)
    db.commit()
    return run


def fail_stale_runs(db: Session) -> int:
    """At startup: a run left queued or running by a restart can never finish. Release its alert."""
    runs = db.scalars(select(PlannerRun).where(PlannerRun.status.in_(ACTIVE))).all()
    for run in runs:
        run.status = "failed"
        run.error = "The server restarted while plans were being generated."
        alert = db.get(Alert, run.alert_id)
        if alert is not None and alert.status == "planning":
            alert.status = "open"
        audit.record(db, "planner_run_failed", "planner_run", run.id, actor="system", error=run.error)
    db.commit()
    return len(runs)


# ---- reading ----------------------------------------------------------------------------------

def _readable_actions(db: Session, actions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    driver_ids = {a["driver_id"] for a in actions if "driver_id" in a}
    session_ids = {r for a in actions for r in (a.get("session_ref"), a.get("from_session_id"), a.get("to_session_ref"))
                   if isinstance(r, int)}
    drivers = {d.id: d for d in db.scalars(select(Driver).where(Driver.id.in_(driver_ids)))} if driver_ids else {}
    sessions = ({s.id: s for s in db.scalars(select(TrainingSession).where(TrainingSession.id.in_(session_ids)))}
                if session_ids else {})
    trainers = {t.id: t.name for t in db.scalars(select(Trainer))}
    rooms = {r.id: r.name for r in db.scalars(select(Room))}
    new_label: dict[str, str] = {}

    def label(ref) -> str:
        if isinstance(ref, str):
            return new_label.get(ref, "a new session")
        s = sessions.get(ref)
        return f"{when(s.start)}, {rooms.get(s.room_id, 'room')}" if s else "a session"

    out = []
    for a in actions:
        if a["type"] == "add_session":
            start = a["start"] if isinstance(a["start"], str) else a["start"].isoformat()
            dt = datetime.fromisoformat(start)
            new_label[a["temp_ref"]] = f"new session {when(dt)}, {rooms.get(a['room_id'], 'room')}"
            out.append({"type": "add_session", "label": new_label[a["temp_ref"]], "start": start,
                        "trainer": trainers.get(a["trainer_id"], "trainer"), "room": rooms.get(a["room_id"], "room"),
                        "capacity": a["capacity"]})
        else:
            d = drivers.get(a["driver_id"])
            who = {"employee_code": d.employee_code, "name": d.name, "shift": d.shift} if d else {}
            if a["type"] == "enroll_driver":
                out.append({"type": "enroll_driver", "driver": who, "to": label(a["session_ref"])})
            else:
                out.append({"type": "move_driver", "driver": who, "from": label(a["from_session_id"]),
                            "to": label(a["to_session_ref"])})
    return out


def run_view(db: Session, run_id: int, with_actions: bool = True) -> dict[str, Any]:
    run = db.get(PlannerRun, run_id)
    if run is None:
        raise not_found("Planner run")
    alert = db.get(Alert, run.alert_id)
    course = db.get(Course, alert.course_id) if alert else None
    specs = db.scalars(select(SpecRow).where(SpecRow.run_id == run.id).order_by(SpecRow.round, SpecRow.index)).all()
    plans = db.scalars(select(PlanRow).where(PlanRow.run_id == run.id).order_by(PlanRow.id)).all()
    plan_by_spec = {p.spec_id: p for p in plans if p.spec_id is not None}

    def plan_out(p: PlanRow | None) -> dict[str, Any] | None:
        if p is None:
            return None
        st = p.solver_stats or {}
        return {"id": p.id, "source": p.source, "status": p.status, "is_valid": p.is_valid, "scores": p.scores,
                "solver_status": st.get("status"), "reason": st.get("reason"), "seconds": st.get("wall_time"),
                "n_actions": len(p.actions),
                "violations": [v.get("message") for v in (p.violations or [])][:10],
                "actions": _readable_actions(db, p.actions) if with_actions else None}

    rounds: dict[int, list] = defaultdict(list)
    for s in specs:
        rounds[s.round].append({"id": s.id, "index": s.index, "source": s.source, "status": s.status,
                                "is_valid": s.is_valid, "is_duplicate": s.is_duplicate, "note": s.note, "spec": s.spec,
                                "plan": plan_out(plan_by_spec.get(s.id))})
    greedy = next((p for p in plans if p.source == "greedy"), None)
    details = run.details or {}
    return {
        "id": run.id, "alert_id": run.alert_id, "course_name": course.name if course else None,
        "status": run.status, "error": run.error, "created_at": run.created_at,
        "n_rounds": run.n_rounds, "n_specs": run.n_specs, "n_plans_valid": run.n_plans_valid,
        "total_tokens": run.total_tokens, "duration_ms": run.duration_ms,
        "llm_calls": details.get("llm_calls", sum(1 for r in details.get("rounds", []) if "prompt_version" in r)),
        "progress": details.get("progress", {}), "trace": details.get("rounds", []),
        "outcome": details.get("outcome"),
        "rounds": [{"round": k, "specs": v} for k, v in sorted(rounds.items())],
        "greedy": plan_out(greedy),
    }


def list_runs(db: Session, alert_id: int | None, limit: int) -> list[dict[str, Any]]:
    q = select(PlannerRun).order_by(PlannerRun.id.desc()).limit(limit)
    if alert_id is not None:
        q = q.where(PlannerRun.alert_id == alert_id)
    return [{"id": r.id, "alert_id": r.alert_id, "status": r.status, "n_plans_valid": r.n_plans_valid,
             "total_tokens": r.total_tokens, "duration_ms": r.duration_ms, "created_at": r.created_at}
            for r in db.scalars(q)]


def _rate(num: float, den: float) -> float | None:
    return round(num / den, 4) if den else None


def metrics(db: Session) -> dict[str, Any]:
    runs = db.scalars(select(PlannerRun).where(PlannerRun.status == "done")).all()
    run_ids = [r.id for r in runs]
    specs = db.scalars(select(SpecRow).where(SpecRow.run_id.in_(run_ids))).all() if run_ids else []
    plans = db.scalars(select(PlanRow).where(PlanRow.run_id.in_(run_ids))).all() if run_ids else []
    llm_specs = [s for s in specs if s.source == "llm"]
    llm_r1 = [s for s in llm_specs if s.round == 1]
    solved_r1 = [s for s in llm_r1 if s.status in ("active", "kept", "replaced", "dropped")]
    proposed_r2 = [s for s in llm_specs if s.round == 2]          # replacements the refine round proposed
    non_empty = [p for p in plans if p.actions]
    disagreements = [p for p in plans if (p.solver_stats or {}).get("status") == "invalid"]
    fallback_runs = [r for r in runs if any(x.get("fallback") for x in (r.details or {}).get("rounds", []))]
    llm_latency = db.scalar(select(func.avg(LLMCall.latency_ms)).where(
        LLMCall.related_type == "planner_run", LLMCall.related_id.in_(run_ids), LLMCall.cache_hit.is_(False))) \
        if run_ids else None
    return {
        "runs": len(runs),
        "valid_spec_rate": _rate(sum(s.is_valid for s in llm_specs), len(llm_specs)),
        "duplicate_rate": _rate(sum(s.is_duplicate for s in llm_specs), sum(s.is_valid for s in llm_specs)),
        "refine_replacement_rate": _rate(len(proposed_r2), len(solved_r1)),
        "avg_tokens_per_run": round(mean(r.total_tokens for r in runs), 1) if runs else None,
        "avg_run_seconds": round(mean((r.duration_ms or 0) for r in runs) / 1000, 2) if runs else None,
        "avg_llm_latency_ms": round(float(llm_latency), 1) if llm_latency is not None else None,
        "avg_llm_calls_per_run": round(mean((r.details or {}).get("llm_calls", 0) for r in runs), 2) if runs else None,
        "valid_plan_rate": _rate(sum(p.is_valid for p in non_empty), len(non_empty)),
        "solver_checker_disagreements": len(disagreements),
        "fallback_rate": _rate(len(fallback_runs), len(runs)),
    }
