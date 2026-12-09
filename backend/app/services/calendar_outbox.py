"""Calendar outbox rules (Phase 11): which session changes are queued for Google Calendar.

Only sessions created or changed by an approved plan or a manual edit are queued, never the seeded year.
A session counts as "synced" once it has a google_event_id or an outbox row; only then do later booking
changes or a cancellation queue an update or delete. A pending row for the same session is merged:
create + update = create, create + delete = nothing (never sent), update + delete = delete.
"""

from __future__ import annotations

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.models import CalendarOutbox, TrainingSession


def is_synced(db: Session, session_id: int) -> bool:
    s = db.get(TrainingSession, session_id)
    if s is not None and s.google_event_id:
        return True
    return bool(db.scalar(select(exists().where(CalendarOutbox.session_id == session_id))))


def enqueue(db: Session, session_id: int, action: str) -> CalendarOutbox | None:
    """Queue one change, merged with a pending row for the same session. Returns the pending row, if any."""
    if action not in ("create", "update", "delete"):
        raise ValueError(action)
    db.flush()
    pending = db.scalar(select(CalendarOutbox).where(CalendarOutbox.session_id == session_id,
                                                     CalendarOutbox.status == "pending")
                        .order_by(CalendarOutbox.id.desc()).limit(1))
    s = db.get(TrainingSession, session_id)
    has_event = bool(s is not None and s.google_event_id)
    if pending is not None:
        if pending.action == "create" and action == "delete":
            if not has_event:
                db.delete(pending)                  # never sent, so nothing to remove from the calendar
                db.flush()
                return None
            pending.action = "delete"
        elif pending.action == "update" and action == "delete":
            pending.action = "delete"
        # create + update, update + create/update, delete + anything: the pending row already covers it
        return pending
    if action == "create" and has_event:
        action = "update"
    row = CalendarOutbox(session_id=session_id, action=action, status="pending")
    db.add(row)
    db.flush()
    return row


def enqueue_if_synced(db: Session, session_id: int, action: str) -> CalendarOutbox | None:
    """For changes that only matter to a session already on the calendar (bookings, cancellations)."""
    return enqueue(db, session_id, action) if is_synced(db, session_id) else None
