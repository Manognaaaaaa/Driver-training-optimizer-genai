from collections import defaultdict
from datetime import datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.database import Base
from app.models import (
    AuditLog,
    Course,
    Depot,
    DisruptionEvent,
    Driver,
    Enrollment,
    ResourceBlock,
    TrainingSession,
)
from app.simulator import rules
from app.simulator.clock import get_sim_now
from app.simulator.engine import advance, is_eligible, shift_on
from app.simulator.seed import KEEP_ON_RESET, data_hash, seed_database

from .test_seed import fresh_db

START = datetime(rules.SIM_YEAR, 1, 1)
DOMAIN_TABLES = [t.name for t in Base.metadata.sorted_tables if t.name not in KEEP_ON_RESET | {"audit_log"}]


@pytest.fixture
def seeded(db):
    seed_database(db, 42)
    return db


def test_advance_moves_clock_and_completes_past_sessions(seeded):
    db = seeded
    result = advance(db, 7)
    now = get_sim_now(db)
    assert now == START + timedelta(days=7)
    assert result.end == now and result.sessions_completed > 0
    left_behind = db.scalar(select(func.count()).select_from(TrainingSession)
                            .where(TrainingSession.status == "scheduled", TrainingSession.end <= now))
    assert left_behind == 0
    statuses = set(db.scalars(select(Enrollment.status).join(TrainingSession)
                              .where(TrainingSession.status == "completed")))
    assert statuses <= {"attended", "no_show"} and "attended" in statuses


def test_advance_rejects_zero_days(seeded):
    with pytest.raises(ValueError):
        advance(seeded, 0)


def test_seven_plus_seven_equals_fourteen():
    a, b = fresh_db(), fresh_db()
    seed_database(a, 42)
    seed_database(b, 42)
    advance(a, 7)
    advance(a, 7)
    advance(b, 14)
    assert data_hash(a, DOMAIN_TABLES) == data_hash(b, DOMAIN_TABLES)


def test_disruptions_cancel_sessions_and_bookings_and_are_audited(seeded, monkeypatch):
    monkeypatch.setattr(rules, "TRAINER_ABSENT_RATE", 1.0)
    monkeypatch.setattr(rules, "ROOM_CLOSED_RATE", 1.0)
    monkeypatch.setattr(rules, "SESSION_CANCELLED_RATE", 1.0)
    db = seeded
    result = advance(db, 1)
    assert result.disruptions == 3
    events = db.scalars(select(DisruptionEvent)).all()
    assert {e.event_type for e in events} == {"trainer_absent", "room_closed", "session_cancelled"}
    assert all(e.source == "simulator" and e.status == "applied" for e in events)
    cancelled = db.scalars(select(TrainingSession).where(TrainingSession.status == "cancelled")).all()
    assert cancelled
    for s in cancelled:
        assert db.scalar(select(func.count()).select_from(Enrollment)
                         .where(Enrollment.session_id == s.id, Enrollment.status == "booked")) == 0
    audits = db.scalars(select(AuditLog).where(AuditLog.action == "disruption_applied")).all()
    assert len(audits) == 3 and all(a.actor == "simulator" for a in audits)
    blocks = db.scalars(select(ResourceBlock)).all()
    assert sorted(b.kind for b in blocks) == ["room", "trainer"]
    assert all(b.disruption_id in {e.id for e in events} for b in blocks)
    assert all(e.payload["events"][0]["event_type"] == e.event_type for e in events)


def test_saturday_booking_books_only_eligible_drivers(seeded):
    db = seeded
    before = db.scalar(select(func.count()).select_from(Enrollment))
    result = advance(db, 14)  # 1 Jan 2026 is a Thursday, so this covers two Saturdays
    assert len(result.weeks_ended) == 2 and result.bookings > 0
    assert db.scalar(select(func.count()).select_from(Enrollment)) == before + result.bookings
    assert db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action == "weekly_booking")) == 2

    depots = {d.id: d.name for d in db.scalars(select(Depot))}
    courses = {c.id: rules.COURSE_BY_CODE[c.code] for c in db.scalars(select(Course))}
    per_day, seats = defaultdict(int), defaultdict(int)
    rows = db.execute(select(Enrollment, TrainingSession, Driver)
                      .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
                      .join(Driver, Driver.id == Enrollment.driver_id)).all()
    for e, s, d in rows:
        assert d.is_active
        assert is_eligible(courses[s.course_id], depots[d.depot_id], d.shift)
        if e.status != "cancelled":
            per_day[(d.id, s.start.date())] += 1
            seats[s.id] += 1
    assert max(per_day.values()) == 1
    for s_id, n in seats.items():
        assert n <= db.get(TrainingSession, s_id).capacity


def test_night_drivers_show_up_less_at_nine_than_at_two(seeded):
    db = seeded
    advance(db, 91)
    rows = db.execute(select(Enrollment.status, TrainingSession.start, Driver.shift)
                      .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
                      .join(Driver, Driver.id == Enrollment.driver_id)
                      .where(Enrollment.status.in_(("attended", "no_show")))).all()
    tally = defaultdict(lambda: [0, 0])
    for status, start, shift in rows:
        if shift_on(shift, start.date()) == "night" and start.hour in (9, 14):
            tally[start.hour][0] += status == "attended"
            tally[start.hour][1] += 1
    assert tally[9][1] >= 30 and tally[14][1] >= 30
    rate = {h: a / n for h, (a, n) in tally.items()}
    assert rate[9] < rate[14] - 0.10
