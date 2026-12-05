from collections import defaultdict
from datetime import datetime

import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, enable_sqlite_foreign_keys
from app.models import (
    Course,
    Depot,
    Driver,
    Enrollment,
    SimState,
    TrainerCourse,
    TrainingSession,
    TrainingTarget,
)
from app.simulator import rules
from app.simulator.engine import is_eligible
from app.simulator.seed import data_hash, seed_database


def fresh_db():
    eng = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    enable_sqlite_foreign_keys(eng)
    Base.metadata.create_all(eng)
    return sessionmaker(bind=eng, expire_on_commit=False)()


@pytest.fixture
def seeded(db):
    seed_database(db, 42)
    return db


def test_same_seed_same_hash_different_seed_differs():
    a, b, c = fresh_db(), fresh_db(), fresh_db()
    seed_database(a, 42)
    seed_database(b, 42)
    seed_database(c, 43)
    assert data_hash(a) == data_hash(b)
    assert data_hash(a) != data_hash(c)


def test_reset_reseeds_to_the_same_hash(seeded):
    first = data_hash(seeded)
    with pytest.raises(RuntimeError):
        seed_database(seeded, 42)
    seed_database(seeded, 42, reset=True)
    assert data_hash(seeded) == first


def test_counts(seeded):
    db = seeded
    assert db.scalar(select(func.count()).select_from(Driver)) == rules.DRIVER_COUNT
    assert db.scalar(select(func.count()).select_from(Course)) == 6
    assert db.scalar(select(func.count()).select_from(TrainingTarget)) == 6
    assert len(set(db.scalars(select(Driver.name)))) == rules.DRIVER_COUNT  # unique names
    state = db.get(SimState, 1)
    assert state.now == datetime(rules.SIM_YEAR, 1, 1) and state.seed == 42


def test_every_course_has_three_qualified_trainers(seeded):
    counts = defaultdict(int)
    per_trainer = defaultdict(int)
    for tc in seeded.scalars(select(TrainerCourse)):
        counts[tc.course_id] += 1
        per_trainer[tc.trainer_id] += 1
    assert len(counts) == 6
    assert min(counts.values()) >= rules.MIN_TRAINERS_PER_COURSE
    assert min(per_trainer.values()) >= rules.TRAINER_COURSES_RANGE[0]


def test_sessions_on_slot_grid_with_qualified_trainer_and_no_double_booking(seeded):
    db = seeded
    quals = {(tc.trainer_id, tc.course_id) for tc in db.scalars(select(TrainerCourse))}
    sessions = db.scalars(select(TrainingSession)).all()
    assert sessions
    by_room, by_trainer = defaultdict(list), defaultdict(list)
    for s in sessions:
        assert s.start.weekday() in rules.WORK_WEEKDAYS
        assert s.start.hour in rules.SLOT_HOURS and s.start.minute == 0
        assert s.start.year == rules.SIM_YEAR
        assert (s.trainer_id, s.course_id) in quals
        by_room[s.room_id].append((s.start, s.end))
        by_trainer[s.trainer_id].append((s.start, s.end))
    for intervals in [*by_room.values(), *by_trainer.values()]:
        intervals.sort()
        for (_, end), (next_start, _) in zip(intervals, intervals[1:], strict=False):
            assert end <= next_start, "double booking"


def test_seed_bookings_are_first_three_weeks_and_eligible(seeded):
    db = seeded
    depots = {d.id: d.name for d in db.scalars(select(Depot))}
    courses = {c.id: rules.COURSE_BY_CODE[c.code] for c in db.scalars(select(Course))}
    rows = db.execute(
        select(Enrollment, TrainingSession, Driver)
        .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
        .join(Driver, Driver.id == Enrollment.driver_id)
    ).all()
    assert rows
    seats = defaultdict(int)
    for e, s, d in rows:
        assert e.status == "booked"
        assert (s.start - datetime(rules.SIM_YEAR, 1, 1)).days < rules.SEED_BOOKING_DAYS
        assert d.is_active
        assert is_eligible(courses[s.course_id], depots[d.depot_id], d.shift)
        seats[s.id] += 1
    for s_id, n in seats.items():
        assert n <= db.get(TrainingSession, s_id).capacity
