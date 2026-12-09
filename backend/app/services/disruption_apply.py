"""The single apply path for disruptions (Phase 8).

Typed disruptions (after a trainer confirms) and simulator disruptions both come through
apply_events, so a cancelled session looks the same whichever way it happened.

What gets changed is decided before this module is called: the resolver (or the simulator) lists the
sessions and bookings to cancel. Applying never searches again, so what the trainer saw in the
preview is exactly what changes.

This module imports only models and the audit helper, so the simulator engine can use it.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.live.bus import publish_after_commit
from app.models import DisruptionEvent, DriverAbsence, Enrollment, ResourceBlock, TrainingSession
from app.services import audit
from app.services.calendar_outbox import enqueue_if_synced

DEFAULT_ABSENCE_REASON = "Reported by a trainer"


@dataclass
class ApplyEvent:
    """One resolved event, ready to apply. Ids here never come from an LLM: the resolver or the
    simulator picked them."""
    event_type: str                       # trainer_absent | room_closed | session_cancelled | driver_absent
    start_date: date
    end_date: date
    time_of_day: str | None = None        # morning | afternoon | evening; None is the whole day
    session_ids: list[int] = field(default_factory=list)      # sessions to cancel
    enrollment_ids: list[int] = field(default_factory=list)   # single bookings to cancel (driver_absent)
    trainer_id: int | None = None
    room_id: int | None = None
    driver_id: int | None = None
    note: str | None = None


@dataclass
class ApplyResult:
    cancelled_sessions: int = 0
    cancelled_bookings: int = 0
    absences: int = 0
    blocks: int = 0
    course_ids: set[int] = field(default_factory=set)
    per_event: list[dict] = field(default_factory=list)


def _cancel_session(db: Session, s: TrainingSession) -> int:
    """Cancel one scheduled session and its booked enrollments. Returns the bookings cancelled."""
    if s.status != "scheduled":
        return 0
    s.status = "cancelled"
    n = 0
    for e in db.scalars(select(Enrollment).where(Enrollment.session_id == s.id, Enrollment.status == "booked")):
        e.status = "cancelled"
        n += 1
    enqueue_if_synced(db, s.id, "delete")          # only sessions already on the calendar
    return n


def apply_events(db: Session, event: DisruptionEvent, items: list[ApplyEvent], actor: str,
                 recompute: bool = True) -> ApplyResult:
    """Apply every item of one disruption event row in the current transaction.

    - cancels the listed sessions and their bookings
    - driver_absent: adds a DriverAbsence and cancels the listed bookings
    - trainer_absent and room_closed: adds a ResourceBlock, so new sessions cannot use them
    - writes audit rows with `actor`
    - recompute=True: refreshes the alert of every course touched and commits (typed disruptions).
      The simulator passes False: its weekly forecast refreshes alerts, and an advance is one commit.
    """
    out = ApplyResult()
    for item in items:
        sessions = [db.get(TrainingSession, sid) for sid in item.session_ids]
        sessions = [s for s in sessions if s is not None]
        bookings = sum(_cancel_session(db, s) for s in sessions)
        n_sessions = sum(1 for s in sessions if s.status == "cancelled")
        out.course_ids |= {s.course_id for s in sessions}

        if item.event_type == "driver_absent" and item.driver_id is not None:
            db.add(DriverAbsence(driver_id=item.driver_id, start_date=item.start_date, end_date=item.end_date,
                                 reason=(item.note or DEFAULT_ABSENCE_REASON)[:255]))
            out.absences += 1
            for eid in item.enrollment_ids:
                e = db.get(Enrollment, eid)
                if e is not None and e.status == "booked":
                    e.status = "cancelled"
                    bookings += 1
                    s = db.get(TrainingSession, e.session_id)
                    if s is not None:
                        out.course_ids.add(s.course_id)

        if item.event_type == "trainer_absent" and item.trainer_id is not None:
            db.add(ResourceBlock(kind="trainer", trainer_id=item.trainer_id, start_date=item.start_date,
                                 end_date=item.end_date, time_of_day=item.time_of_day, disruption_id=event.id,
                                 reason=(item.note or "Trainer away")[:255]))
            out.blocks += 1
        if item.event_type == "room_closed" and item.room_id is not None:
            db.add(ResourceBlock(kind="room", room_id=item.room_id, start_date=item.start_date,
                                 end_date=item.end_date, time_of_day=item.time_of_day, disruption_id=event.id,
                                 reason=(item.note or "Room closed")[:255]))
            out.blocks += 1

        out.cancelled_sessions += n_sessions
        out.cancelled_bookings += bookings
        out.per_event.append({"event_type": item.event_type, "cancelled_sessions": n_sessions,
                              "cancelled_bookings": bookings})

    db.flush()
    audit.record(db, "disruption_applied", "disruption_event", event.id, actor=actor,
                 event_type=event.event_type, cancelled_sessions=out.cancelled_sessions,
                 cancelled_bookings=out.cancelled_bookings, absences=out.absences, blocks=out.blocks,
                 courses=sorted(out.course_ids), events=(event.payload or {}).get("events"))
    publish_after_commit(db, "disruption_applied", event_type=event.event_type, actor=actor,
                         cancelled_sessions=out.cancelled_sessions, cancelled_bookings=out.cancelled_bookings)
    if recompute and out.course_ids:
        from app.services.alerts import recompute_courses  # late import: alerts pulls in the forecast
        recompute_courses(db, out.course_ids)
    return out
