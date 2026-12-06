"""Disruptions (Phase 8): read a typed message, preview it, and apply it only when a trainer confirms.

Flow:
1. parse_and_store: the parser reads the text, the resolver matches names and lists the affected
   sessions. The row is stored as `parsed` (everything matched) or `needs_confirmation`, or
   `failed` when the AI could not read it. Nothing in the schedule changes yet (rule 5).
2. create_manual: the structured form. Same preview, no AI.
3. confirm: the trainer's picks are added, everything is resolved again against the current data,
   and disruption_apply.apply_events makes the change in one transaction. The alerts of every
   course touched are refreshed.
4. reject: the row is closed and nothing changes.

The LLM never writes here: it only returns text that the parser turns into events (rule 1).
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.llm.base import LLMRequest, LLMResult
from app.llm.disruption_parser import parse_text
from app.models import Course, DisruptionEvent, TrainingSession
from app.services import audit
from app.services.alerts import active_alert, recompute_courses
from app.services.common import sim_now
from app.services.disruption_apply import apply_events
from app.services.errors import DomainError, conflict, not_found
from app.services.planner_runs import ensure_no_active_run
from app.services.resolver import READY, EventInput, Resolved, overall_status, plural, resolve, span_text

PENDING = ("parsed", "needs_confirmation")
LLMCall = Callable[[LLMRequest], LLMResult]
MAX_TEXT = 2000


def _event_type(inputs: list[EventInput]) -> str:
    types = {e.event_type for e in inputs}
    return types.pop() if len(inputs) == 1 or len(types) == 1 else "multiple"


def _store_resolution(row: DisruptionEvent, resolved: list[Resolved], **extra: Any) -> None:
    row.resolution = {**(row.resolution or {}), "events": [r.to_dict() for r in resolved], **extra}


def _get(db: Session, event_id: int) -> DisruptionEvent:
    row = db.get(DisruptionEvent, event_id)
    if row is None:
        raise not_found("Disruption")
    return row


# ---- reading ----------------------------------------------------------------------------------

def _simulator_events(row: DisruptionEvent) -> list[dict[str, Any]]:
    """Simulator rows store the facts only. Older rows keep them flat, newer ones under "events"."""
    payload = row.payload or {}
    raw = payload.get("events") or [{"event_type": row.event_type, **payload}]
    res = row.resolution or {}
    out = []
    for i, e in enumerate(raw):
        name = e.get("trainer_name") or e.get("room_name") or e.get("course_name") or e.get("driver_name") or ""
        first = e.get("start_date") or (e.get("start") or "")[:10]
        last = e.get("end_date") or first
        span = span_text(date.fromisoformat(first), date.fromisoformat(last)) if first else ""
        kind = {"trainer_absent": f"Trainer: {name}, off {span}", "room_closed": f"Room: {name}, closed {span}",
                "session_cancelled": f"Session: {name}, {span}"}.get(e.get("event_type"), name)
        out.append({"index": i, "event_type": e.get("event_type"), "status": "resolved", "summary": kind,
                    "n_sessions": res.get("cancelled_sessions", 0), "n_bookings": res.get("cancelled_bookings", 0),
                    "sessions": [], "session_candidates": [], "warnings": [], "match": None, "entity": None,
                    "effect": f"Cancelled {plural(res.get('cancelled_sessions', 0), 'session')} and "
                              f"{plural(res.get('cancelled_bookings', 0), 'booking')}.",
                    "start_date": first or None, "end_date": last or None, "message": None})
    return out


def view(row: DisruptionEvent) -> dict[str, Any]:
    res = row.resolution or {}
    events = _simulator_events(row) if row.source == "simulator" else res.get("events", [])
    return {
        "id": row.id, "source": row.source, "manual": bool((row.payload or {}).get("manual")),
        "raw_text": row.raw_text, "event_type": row.event_type, "status": row.status,
        "created_at": row.created_at.isoformat(timespec="seconds") if row.created_at else None,
        "sim_time": res.get("sim_time"), "events": events,
        "parse": (row.payload or {}).get("parse"), "error": res.get("error"),
        "applied": res.get("applied"), "alerts": res.get("alerts", []),
    }


def get_disruption(db: Session, event_id: int) -> dict[str, Any]:
    return view(_get(db, event_id))


def list_disruptions(db: Session, limit: int = 50, offset: int = 0, status: str | None = None,
                     source: str | None = None, event_type: str | None = None) -> dict[str, Any]:
    stmt = select(DisruptionEvent)
    if status:
        stmt = stmt.where(DisruptionEvent.status == status)
    if source:
        stmt = stmt.where(DisruptionEvent.source == source)
    if event_type:
        stmt = stmt.where(DisruptionEvent.event_type == event_type)
    rows = db.scalars(stmt.order_by(DisruptionEvent.id.desc())).all()
    return {"items": [view(r) for r in rows[offset:offset + limit]], "total": len(rows), "limit": limit,
            "offset": offset}


# ---- creating ---------------------------------------------------------------------------------

def parse_and_store(db: Session, text: str, call: LLMCall) -> dict[str, Any]:
    text = (text or "").strip()
    if not text:
        raise DomainError(422, "empty_text", "Describe what happened first.")
    if len(text) > MAX_TEXT:
        raise DomainError(422, "text_too_long", f"Please keep the message under {MAX_TEXT} characters.")
    now = sim_now(db)
    row = DisruptionEvent(source="typed", raw_text=text, event_type="other", status="parsed", payload={},
                          resolution={"sim_time": now.isoformat(timespec="minutes")})
    db.add(row)
    db.commit()            # the LLM call is logged from its own session and points at this row

    outcome = parse_text(db, text, call, today=now.date(), related_id=row.id)
    if outcome.status == "failed":
        row.status = "failed"
        row.payload = {"events": [], "parse": outcome.trace()}
        row.resolution = {**row.resolution, "events": [], "error": outcome.error}
        audit.record(db, "disruption_parse_failed", "disruption_event", row.id, actor="system",
                     error=outcome.error)
        db.commit()
        return view(row)

    inputs = [EventInput.from_dict(e.model_dump(mode="json")) for e in outcome.events]
    resolved = resolve(db, inputs, now)
    row.event_type = _event_type(inputs)
    row.status = overall_status(resolved)
    row.payload = {"events": [e.to_dict() for e in inputs], "parse": outcome.trace()}
    _store_resolution(row, resolved)
    audit.record(db, "disruption_parsed", "disruption_event", row.id, actor="agent",
                 events=len(inputs), types=[e.event_type for e in inputs],
                 statuses=[r.status for r in resolved], tokens=outcome.tokens)
    db.commit()
    return view(row)


KEY_FIELD = {"trainer_absent": "trainer_id", "room_closed": "room_id", "driver_absent": "driver_id"}


def create_manual(db: Session, data: dict[str, Any]) -> dict[str, Any]:
    """The structured form: one event with the record already picked."""
    event_type = data["event_type"]
    now = sim_now(db)
    ev = EventInput(event_type=event_type, start_date=data.get("start_date"), end_date=data.get("end_date"),
                    time_of_day=data.get("time_of_day"), note=data.get("note"))
    if event_type == "session_cancelled":
        session = db.get(TrainingSession, data.get("session_id") or 0)
        if session is None:
            raise DomainError(422, "missing_session", "Pick the session to cancel.")
        ev.key, ev.session_keys = session.course_id, [session.id]
        ev.course_name = db.get(Course, session.course_id).name
        ev.start_date = ev.end_date = session.start.date()
        ev.time_of_day = None
    else:
        key = data.get(KEY_FIELD[event_type])
        if key is None:
            raise DomainError(422, "missing_record", f"Pick the {KEY_FIELD[event_type][:-3]}.")
        ev.key = key
        if ev.start_date is None:
            raise DomainError(422, "missing_dates", "Give the first day.")
    resolved = resolve(db, [ev], now)
    if resolved[0].entity is None:
        raise not_found(KEY_FIELD.get(event_type, "session_id")[:-3].capitalize())
    row = DisruptionEvent(source="typed", raw_text=None, event_type=event_type, status=overall_status(resolved),
                          payload={"events": [ev.to_dict()], "manual": True},
                          resolution={"sim_time": now.isoformat(timespec="minutes")})
    _store_resolution(row, resolved)
    db.add(row)
    db.flush()
    audit.record(db, "disruption_reported", "disruption_event", row.id, actor="trainer", event_type=event_type,
                 manual=True)
    db.commit()
    return view(row)


# ---- deciding ---------------------------------------------------------------------------------

def _with_choices(inputs: list[EventInput], choices: list[dict[str, Any]]) -> list[EventInput]:
    for c in choices:
        i = c.get("index")
        if not isinstance(i, int) or not 0 <= i < len(inputs):
            raise DomainError(422, "bad_choice", f"There is no event number {i}.")
        ev = inputs[i]
        if c.get("skip"):
            ev.skip = True
            continue
        ev.skip = False
        if c.get("key") is not None:
            ev.key = int(c["key"])
        if c.get("session_keys"):
            ev.session_keys = [int(k) for k in c["session_keys"]]
    return inputs


def confirm(db: Session, event_id: int, choices: list[dict[str, Any]]) -> dict[str, Any]:
    row = _get(db, event_id)
    if row.status not in PENDING:
        raise conflict("not_pending", f"This disruption is already {row.status.replace('_', ' ')}.")
    ensure_no_active_run(db, "apply a disruption")
    now = sim_now(db)
    inputs = _with_choices([EventInput.from_dict(e) for e in (row.payload or {}).get("events", [])], choices)
    resolved = resolve(db, inputs, now)
    blocking = [r for r in resolved if r.status not in READY]
    if blocking:
        _store_resolution(row, resolved)
        db.commit()
        first = blocking[0]
        raise conflict("unresolved", f"Event {first.index + 1} is not settled yet: "
                                     f"{first.message or 'pick a match or skip it'}")
    to_apply = [r for r in resolved if r.status == "resolved"]
    if not to_apply:
        raise conflict("nothing_to_apply", "Every event is skipped. Reject the message instead.")

    row.status = "applied"
    row.payload = {**row.payload, "events": [e.to_dict() for e in inputs]}
    result = apply_events(db, row, [r.to_apply() for r in to_apply], actor="trainer", recompute=False)
    applied = {"cancelled_sessions": result.cancelled_sessions, "cancelled_bookings": result.cancelled_bookings,
               "absences": result.absences, "blocks": result.blocks,
               "applied_at": now.isoformat(timespec="minutes")}
    _store_resolution(row, resolved, applied=applied)
    audit.record(db, "disruption_confirmed", "disruption_event", row.id, actor="trainer",
                 applied=[r.index for r in to_apply], skipped=[r.index for r in resolved if r.status == "skipped"])
    actions = recompute_courses(db, result.course_ids) if result.course_ids else {}
    if not actions:
        db.commit()
    alerts = []
    for course_id, action in sorted(actions.items()):
        alert = active_alert(db, course_id)
        alerts.append({"course": db.get(Course, course_id).name, "change": action,
                       "alert_status": alert.status if alert else None,
                       "risk_level": alert.risk_level if alert else None})
    row.resolution = {**row.resolution, "alerts": alerts}
    db.commit()
    return view(row)


def reject(db: Session, event_id: int) -> dict[str, Any]:
    row = _get(db, event_id)
    if row.status not in (*PENDING, "failed"):
        raise conflict("not_pending", f"This disruption is already {row.status.replace('_', ' ')}.")
    row.status = "rejected"
    audit.record(db, "disruption_rejected", "disruption_event", row.id, actor="trainer")
    db.commit()
    return view(row)
