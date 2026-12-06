"""Create one row in every table, read it back, and check key constraints."""

from datetime import date, datetime

import pytest
from sqlalchemy import inspect, select
from sqlalchemy.exc import IntegrityError

from app.database import Base
from app.models import (
    EXPECTED_TABLE_COUNT,
    Alert,
    AuditLog,
    CalendarOutbox,
    Course,
    Depot,
    DisruptionEvent,
    Driver,
    DriverAbsence,
    Enrollment,
    ForecastSnapshot,
    LLMCache,
    LLMCall,
    Plan,
    PlannerRun,
    Reminder,
    ResourceBlock,
    Room,
    SimState,
    StrategySpec,
    Trainer,
    TrainerCourse,
    TrainingSession,
    TrainingTarget,
)

T0 = datetime(2026, 1, 11, 9, 0)


def seed_one_of_each(db) -> dict[str, object]:
    """Insert one row per table in foreign-key order. Returns the objects by table name."""
    rows: dict[str, object] = {}

    depot = Depot(name="Al Quoz")
    db.add(depot)
    db.flush()
    rows["depots"] = depot

    course = Course(code="DD", name="Defensive Driving", duration_hours=4, default_capacity=12, is_mandatory=True)
    trainer = Trainer(name="Ahmed Khan", max_sessions_per_week=5)
    db.add_all([course, trainer])
    db.flush()
    rows["courses"], rows["trainers"] = course, trainer

    driver = Driver(
        employee_code="D0001", name="Sam Lee", nationality="IN", shift="day",
        depot_id=depot.id, hire_date=date(2020, 5, 1),
    )
    room = Room(name="Room A", depot_id=depot.id, capacity=12)
    db.add_all([driver, room])
    db.flush()
    rows["drivers"], rows["rooms"] = driver, room

    rows["trainer_courses"] = TrainerCourse(trainer_id=trainer.id, course_id=course.id)
    rows["training_targets"] = TrainingTarget(course_id=course.id, year=2026, target_completions=200)

    session = TrainingSession(
        course_id=course.id, trainer_id=trainer.id, room_id=room.id,
        start=T0, end=datetime(2026, 1, 11, 13, 0), capacity=12,
    )
    db.add(session)
    db.flush()
    rows["sessions"] = session

    rows["enrollments"] = Enrollment(driver_id=driver.id, session_id=session.id)
    rows["driver_absences"] = DriverAbsence(
        driver_id=driver.id, start_date=date(2026, 2, 1), end_date=date(2026, 2, 3), reason="Sick leave",
    )
    rows["resource_blocks"] = ResourceBlock(
        kind="trainer", trainer_id=trainer.id, start_date=date(2026, 2, 1), end_date=date(2026, 2, 2), reason="Sick",
    )
    rows["sim_state"] = SimState(id=1, now=T0, started_at=T0, seed=42)

    alert = Alert(
        course_id=course.id, risk_level="high", shortfall_type="capacity_gap",
        details={"gap": 40}, opened_at=T0, updated_at=T0,
    )
    db.add(alert)
    db.flush()
    rows["alerts"] = alert

    rows["forecast_snapshots"] = ForecastSnapshot(
        course_id=course.id, sim_date=date(2026, 1, 11), attended=10, target=200,
        projected=150.0, low=120.0, high=180.0, p_hit=0.2, risk_level="high",
    )
    rows["disruption_events"] = DisruptionEvent(
        source="typed", raw_text="Trainer Ahmed is off sick next week",
        event_type="trainer_absent", payload={"trainer_name": "Ahmed"},
    )

    run = PlannerRun(alert_id=alert.id)
    db.add(run)
    db.flush()
    rows["planner_runs"] = run

    spec = StrategySpec(run_id=run.id, round=1, index=0, spec={"levers": ["add_sessions"]}, is_valid=True)
    db.add(spec)
    db.flush()
    rows["strategy_specs"] = spec

    rows["plans"] = Plan(
        run_id=run.id, spec_id=spec.id, actions=[{"type": "enroll"}], plan_hash="abc123",
        is_valid=True, scores={"changes": 1},
    )
    rows["reminders"] = Reminder(
        driver_id=driver.id, session_id=session.id, text="See you on Sunday at 09:00.", group="treatment",
    )
    rows["calendar_outbox"] = CalendarOutbox(session_id=session.id, action="create")
    rows["llm_calls"] = LLMCall(
        task="parser", provider="groq", model="openai/gpt-oss-20b", prompt_version="parser_v1",
        input_tokens=100, output_tokens=50, latency_ms=300,
    )
    rows["llm_cache"] = LLMCache(
        key="k" * 64, task="parser", model="openai/gpt-oss-20b", prompt_version="parser_v1",
        response={"events": []},
    )
    rows["audit_log"] = AuditLog(
        actor="system", action="test_insert", entity_type="course", entity_id=course.id, sim_time=T0,
    )

    db.add_all(rows.values())
    db.commit()
    return rows


def test_schema_has_all_tables(engine):
    assert len(inspect(engine).get_table_names()) == EXPECTED_TABLE_COUNT
    assert len(Base.metadata.tables) == EXPECTED_TABLE_COUNT


def test_one_row_per_table_round_trip(db):
    rows = seed_one_of_each(db)
    assert set(rows) == set(Base.metadata.tables), "every table must get a row"
    db.expunge_all()

    for table_name, original in rows.items():
        model = type(original)
        fetched = db.scalars(select(model)).all()
        assert len(fetched) == 1, table_name

    assert db.scalar(select(Driver)).employee_code == "D0001"
    assert db.scalar(select(TrainingSession)).end == datetime(2026, 1, 11, 13, 0)
    assert db.scalar(select(Reminder)).group == "treatment"
    assert db.scalar(select(StrategySpec)).index == 0
    assert db.scalar(select(Alert)).details == {"gap": 40}
    assert db.scalar(select(Enrollment)).created_at is not None


def test_duplicate_enrollment_rejected(db):
    rows = seed_one_of_each(db)
    db.add(Enrollment(driver_id=rows["drivers"].id, session_id=rows["sessions"].id))
    with pytest.raises(IntegrityError):
        db.commit()


def test_foreign_keys_enforced(db):
    db.add(Room(name="Orphan room", depot_id=999, capacity=10))
    with pytest.raises(IntegrityError):
        db.commit()


def test_status_check_constraint(db):
    rows = seed_one_of_each(db)
    db.add(Alert(
        course_id=rows["courses"].id, status="not_a_status", risk_level="high",
        shortfall_type="capacity_gap", opened_at=T0, updated_at=T0,
    ))
    with pytest.raises(IntegrityError):
        db.commit()


def test_sim_state_is_single_row(db):
    db.add(SimState(id=2, now=T0, started_at=T0, seed=42))
    with pytest.raises(IntegrityError):
        db.commit()
