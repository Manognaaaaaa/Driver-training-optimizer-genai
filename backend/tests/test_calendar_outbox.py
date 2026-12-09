"""Phase 11 outbox rules: what is queued for Google Calendar, and how pending rows merge."""

from __future__ import annotations

from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.models import CalendarOutbox, Course, Room, Trainer, TrainingSession
from app.services.calendar_outbox import enqueue, enqueue_if_synced, is_synced
from app.simulator.engine import advance
from app.simulator.seed import seed_database


@pytest.fixture
def seeded(db):
    seed_database(db, 42)
    db.commit()
    return db


def pending(db):
    return [(r.session_id, r.action) for r in db.scalars(select(CalendarOutbox).where(
        CalendarOutbox.status == "pending").order_by(CalendarOutbox.id))]


def a_session(db) -> TrainingSession:
    return db.scalars(select(TrainingSession).where(TrainingSession.status == "scheduled")
                      .order_by(TrainingSession.start.desc())).first()


def test_seed_and_sim_advance_queue_nothing(seeded):
    advance(seeded, 14)
    assert seeded.scalar(select(func.count()).select_from(CalendarOutbox)) == 0


def test_merge_rules(seeded):
    s = a_session(seeded)
    enqueue(seeded, s.id, "create")
    enqueue(seeded, s.id, "update")
    assert pending(seeded) == [(s.id, "create")]
    enqueue(seeded, s.id, "delete")                      # never sent: both vanish
    assert pending(seeded) == []

    s.google_event_id = "abc"
    enqueue(seeded, s.id, "create")                      # already on the calendar: becomes an update
    assert pending(seeded) == [(s.id, "update")]
    enqueue(seeded, s.id, "update")
    enqueue(seeded, s.id, "delete")
    assert pending(seeded) == [(s.id, "delete")]


def test_bookings_only_queue_synced_sessions(seeded):
    s = a_session(seeded)
    assert not is_synced(seeded, s.id)
    assert enqueue_if_synced(seeded, s.id, "update") is None and pending(seeded) == []
    s.google_event_id = "abc"
    assert enqueue_if_synced(seeded, s.id, "update") is not None


def test_manual_session_create_then_cancel(seeded):
    from app.schemas.scheduling import SessionIn
    from app.services.errors import DomainError
    from app.services.sessions import cancel_session, create_session
    from app.simulator.clock import get_sim_now

    now = get_sim_now(seeded)
    course = seeded.scalars(select(Course)).first()
    made = None
    for days in range(5, 40):
        day = now + timedelta(days=days)
        for trainer in seeded.scalars(select(Trainer)):
            for room in seeded.scalars(select(Room)):
                try:
                    made = create_session(seeded, SessionIn(course_id=course.id, trainer_id=trainer.id,
                                                            room_id=room.id, start=day.replace(hour=18)))
                    break
                except DomainError:
                    seeded.rollback()
            if made:
                break
        if made:
            break
    assert made, "no free slot found"
    assert pending(seeded) == [(made.id, "create")]
    cancel_session(seeded, made.id)
    assert pending(seeded) == []                         # created and cancelled before any sync
