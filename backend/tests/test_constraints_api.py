"""POST /api/constraints/check: a dry run that explains a bad plan and writes nothing."""

from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import Base
from app.models import Driver, TrainingSession
from app.simulator.clock import get_sim_now


def counts(engine) -> dict[str, int]:
    with Session(engine) as db:
        return {t.name: db.scalar(select(func.count()).select_from(t)) for t in Base.metadata.sorted_tables}


def test_bad_plan_gets_clear_violations_and_nothing_is_written(client, engine):
    assert client.post("/api/sim/reset", json={"seed": 42}).status_code == 200
    with Session(engine) as db:
        now = get_sim_now(db)
        night = db.scalars(select(Driver).where(Driver.shift == "night", Driver.is_active)).first()
        morning = next(s for s in db.scalars(select(TrainingSession).where(      # plain Python: works on Postgres too
            TrainingSession.status == "scheduled", TrainingSession.start > now + timedelta(days=3))
            .order_by(TrainingSession.start)) if s.start.hour == 9)
        start = morning.start.replace(hour=10)   # off the 09:00 / 14:00 / 18:00 grid
        body = {"course_id": morning.course_id, "actions": [
            {"type": "enroll_driver", "driver_id": 99999, "session_ref": morning.id},
            {"type": "add_session", "temp_ref": "new:1", "course_id": morning.course_id,
             "trainer_id": morning.trainer_id, "room_id": morning.room_id, "start": start.isoformat(),
             "end": (start + (morning.end - morning.start)).isoformat(), "capacity": 8},
            {"type": "enroll_driver", "driver_id": night.id, "session_ref": morning.id},
        ]}
    before = counts(engine)
    r = client.post("/api/constraints/check", json=body)
    assert r.status_code == 200
    out = r.json()
    found = {v["code"] for v in out["violations"]}
    assert {"UNKNOWN_DRIVER", "OFF_GRID_SLOT", "NIGHT_SHIFT_MORNING"} <= found
    assert out["is_valid"] is False
    assert out["summary"]["hallucination"] == 1 and out["summary"]["shift"] >= 1
    unknown = next(v for v in out["violations"] if v["code"] == "UNKNOWN_DRIVER")
    assert unknown["action_index"] == 0 and unknown["message"] == "There is no driver with id 99999."
    assert counts(engine) == before


def test_malformed_plan_is_a_schema_violation(client):
    r = client.post("/api/constraints/check", json={"actions": [{"type": "teleport"}]})
    assert r.status_code == 200
    out = r.json()
    assert out["is_valid"] is False and {v["code"] for v in out["violations"]} == {"SCHEMA_ERROR"}
    assert out["summary"] == {"schema": len(out["violations"])}
