"""Approve and reject ranked plans (Phase 9, pipeline step 9).

Approve:
1. The alert must be plans_ready and the plan one of its ranked, proposed plans.
2. check_plan runs again on the current data (rule 4). A plan that no longer fits is superseded and
   refused with 409 plan_stale and its violations; nothing else changes.
3. Otherwise every action is applied in one transaction: new sessions (source "plan"), bookings and
   moves; the plan is approved, the alert's other proposed plans superseded and the alert approved;
   calendar_outbox rows are queued; audit rows are written with actor "trainer"; and the course
   forecast is recomputed into the alert, so the approved alert starts from the new numbers.
   Any error rolls the whole thing back.

Reject one plan, or all of them, with a reason. When no ranked plan is left the alert becomes
"rejected", so plans can be generated again. Undo is not part of this phase.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Alert, Course, Driver, Enrollment, PlannerRun, TrainingSession
from app.models import Plan as PlanRow
from app.schemas.plan import AddSession, EnrollDriver, MoveDriver, Plan, parse_plan
from app.live.bus import alert_changed, publish_after_commit
from app.services import audit
from app.services.calendar_outbox import enqueue
from app.services.common import get_or_404, sim_now
from app.services.constraints import check_plan
from app.services.calendar_outbox import enqueue
from app.services.errors import conflict, not_found
from app.services.forecasting import forecast_all

ACTOR = "trainer"


# ---- lookups and guards ------------------------------------------------------------------------

def _alert_plans(db: Session, alert_id: int, status: str = "proposed") -> list[PlanRow]:
    run_ids = select(PlannerRun.id).where(PlannerRun.alert_id == alert_id)
    return list(db.scalars(select(PlanRow).where(PlanRow.run_id.in_(run_ids), PlanRow.status == status)
                           .order_by(PlanRow.rank, PlanRow.id)))


def _load(db: Session, alert_id: int, plan_id: int) -> tuple[Alert, PlanRow]:
    alert = get_or_404(db, Alert, alert_id, "Alert")
    plan = db.get(PlanRow, plan_id)
    run = db.get(PlannerRun, plan.run_id) if plan else None
    if plan is None or run is None or run.alert_id != alert.id:
        raise not_found("Plan")
    return alert, plan


def _require_ready(alert: Alert) -> None:
    if alert.status != "plans_ready":
        raise conflict("alert_not_ready", f"This alert is {alert.status.replace('_', ' ')}, so there are no plans to "
                                          "decide on.")


def _require_open(plan: PlanRow) -> None:
    if plan.status != "proposed" or plan.rank is None:
        raise conflict("plan_not_open", f"This plan is {plan.status} and can no longer be decided on.")


def _set_alert(db: Session, alert: Alert, status: str, now: datetime, **details: Any) -> None:
    old = alert.status
    alert.status, alert.updated_at = status, now
    audit.record(db, "alert_status_changed", "alert", alert.id, actor=ACTOR, old=old, new=status, **details)


# ---- approve -----------------------------------------------------------------------------------

def _book(db: Session, driver_id: int, session_id: int) -> Enrollment:
    """Book a driver, reusing a cancelled row (one row per driver and session)."""
    e = db.scalar(select(Enrollment).where(Enrollment.driver_id == driver_id, Enrollment.session_id == session_id))
    if e is None:
        e = Enrollment(driver_id=driver_id, session_id=session_id, status="booked")
        db.add(e)
    else:
        e.status = "booked"
    db.flush()
    return e


def _apply(db: Session, plan: Plan, row: PlanRow) -> dict[str, Any]:
    refs: dict[str, int] = {}
    new_sessions: list[int] = []
    touched: set[int] = set()
    codes = {d.id: d.employee_code for d in db.scalars(select(Driver).where(Driver.id.in_(
        [a.driver_id for a in plan.actions if not isinstance(a, AddSession)])))}
    counts = {"sessions_created": 0, "bookings": 0, "moves": 0}

    def sid(ref: int | str) -> int:
        return refs[ref] if isinstance(ref, str) else ref

    for a in plan.actions:
        if isinstance(a, AddSession):
            s = TrainingSession(course_id=a.course_id, trainer_id=a.trainer_id, room_id=a.room_id, start=a.start,
                                end=a.end, capacity=a.capacity, status="scheduled", source="plan")
            db.add(s)
            db.flush()
            refs[a.temp_ref] = s.id
            new_sessions.append(s.id)
            counts["sessions_created"] += 1
            audit.record(db, "session_created", "session", s.id, actor=ACTOR, plan_id=row.id, source="plan",
                         start=a.start, trainer_id=a.trainer_id, room_id=a.room_id, capacity=a.capacity)
        elif isinstance(a, EnrollDriver):
            target = sid(a.session_ref)
            e = _book(db, a.driver_id, target)
            touched.add(target)
            counts["bookings"] += 1
            audit.record(db, "enrollment_created", "enrollment", e.id, actor=ACTOR, plan_id=row.id,
                         session_id=target, employee_code=codes.get(a.driver_id))
        elif isinstance(a, MoveDriver):
            old = db.scalar(select(Enrollment).where(Enrollment.driver_id == a.driver_id,
                                                     Enrollment.session_id == a.from_session_id,
                                                     Enrollment.status == "booked"))
            if old is None:            # check_plan just passed, so this means the data changed under us
                raise conflict("plan_stale", "A booking this plan moves no longer exists.")
            old.status = "cancelled"
            target = sid(a.to_session_ref)
            e = _book(db, a.driver_id, target)
            touched |= {a.from_session_id, target}
            counts["moves"] += 1
            audit.record(db, "enrollment_moved", "enrollment", e.id, actor=ACTOR, plan_id=row.id,
                         from_session_id=a.from_session_id, to_session_id=target,
                         employee_code=codes.get(a.driver_id))

    for s in new_sessions:
        enqueue(db, s, "create")
    for s in sorted(touched - set(new_sessions)):
        enqueue(db, s, "update")
    db.flush()
    changed = sorted(touched - set(new_sessions))
    return {**counts, "new_session_ids": new_sessions, "changed_session_ids": changed,
            "outbox": len(new_sessions) + len(changed)}


def approve(db: Session, alert_id: int, plan_id: int) -> dict[str, Any]:
    alert, row = _load(db, alert_id, plan_id)
    _require_ready(alert)
    _require_open(row)
    now = sim_now(db)
    raw = {"course_id": alert.course_id, "alert_id": alert.id, "actions": row.actions}

    check = check_plan(db, raw, now)
    if not check.is_valid:
        row.status = "superseded"
        row.violations = [v.model_dump(mode="json") for v in check.violations]
        audit.record(db, "plan_refused_stale", "plan", row.id, actor=ACTOR, alert_id=alert.id,
                     violations=len(check.violations), codes=sorted({v.code for v in check.violations}))
        db.commit()
        raise conflict("plan_stale", "The schedule has changed since this plan was made, so it no longer fits. "
                                     "Choose another plan or generate new ones.",
                       violations=[{"code": v.code, "message": v.message} for v in check.violations])

    plan = parse_plan(raw)
    assert isinstance(plan, Plan)          # check_plan accepted it
    before = dict(alert.details or {})
    now_before = forecast_all(db, now)[alert.course_id].details()
    try:
        applied = _apply(db, plan, row)
        row.status = "approved"
        for other in _alert_plans(db, alert.id):
            if other.id != row.id:
                other.status = "superseded"
        db.flush()
        fc = forecast_all(db, now)[alert.course_id]
        after = fc.details()
        approved = {"plan_id": row.id, "tag": row.tag, "at": now.isoformat(),
                    "projected_before": now_before["projected"], "p_hit_before": now_before["p_hit"],
                    "projected_after": after["projected"], "p_hit_after": after["p_hit"], **applied}
        # The fresh forecast becomes the alert's baseline, so the weekly check does not call it stale.
        alert.details = {**after, "message": before.get("message"), "approved": approved}
        if fc.risk_level != "insufficient_data":
            alert.risk_level = fc.risk_level
        _set_alert(db, alert, "approved", now, plan_id=row.id)
        audit.record(db, "plan_approved", "plan", row.id, actor=ACTOR, alert_id=alert.id, tag=row.tag,
                     **{k: v for k, v in approved.items() if k not in ("plan_id", "tag", "at")})
        course = db.get(Course, alert.course_id)
        publish_after_commit(db, "plan_approved", alert_id=alert.id, course=course.name, tag=row.tag,
                             sessions_created=approved["sessions_created"], bookings=approved["bookings"],
                             moves=approved["moves"])
        alert_changed(db, alert, "approved")
        db.commit()
    except Exception:
        db.rollback()
        raise
    course = db.get(Course, alert.course_id)
    return {"alert_id": alert.id, "plan_id": row.id, "alert_status": alert.status, "course_name": course.name,
            **{k: approved[k] for k in ("sessions_created", "bookings", "moves", "outbox", "projected_before",
                                        "projected_after", "p_hit_before", "p_hit_after", "new_session_ids",
                                        "changed_session_ids")},
            "risk_level": alert.risk_level}


# ---- reject ------------------------------------------------------------------------------------

def reject(db: Session, alert_id: int, plan_id: int, reason: str) -> dict[str, Any]:
    alert, row = _load(db, alert_id, plan_id)
    _require_ready(alert)
    _require_open(row)
    now = sim_now(db)
    row.status = "rejected"
    db.flush()
    audit.record(db, "plan_rejected", "plan", row.id, actor=ACTOR, alert_id=alert.id, tag=row.tag, reason=reason)
    left = [p for p in _alert_plans(db, alert.id) if p.rank is not None]
    if not left:
        _set_alert(db, alert, "rejected", now, reason="every plan was rejected")
    alert_changed(db, alert, "plan_rejected")
    db.commit()
    return {"alert_id": alert.id, "plan_id": row.id, "alert_status": alert.status, "plans_left": len(left)}


def reject_all(db: Session, alert_id: int, reason: str) -> dict[str, Any]:
    alert = get_or_404(db, Alert, alert_id, "Alert")
    _require_ready(alert)
    now = sim_now(db)
    plans = _alert_plans(db, alert.id)
    for p in plans:
        p.status = "rejected"
    audit.record(db, "plans_rejected_all", "alert", alert.id, actor=ACTOR, reason=reason,
                 plan_ids=[p.id for p in plans if p.rank is not None])
    _set_alert(db, alert, "rejected", now, reason=reason)
    alert_changed(db, alert, "rejected")
    db.commit()
    return {"alert_id": alert.id, "alert_status": alert.status, "rejected": sum(1 for p in plans if p.rank)}
