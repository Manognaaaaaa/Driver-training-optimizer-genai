"""Disruption service: parse, preview, confirm, reject (FakeLLMClient only). Seed 42 on Sun 1 Mar 2026."""

from __future__ import annotations

from datetime import date, datetime

import pytest
from sqlalchemy import select

from app.database import Base
from app.models import (Alert, AuditLog, Course, DisruptionEvent, Driver, DriverAbsence, Enrollment, PlannerRun,
                        ResourceBlock, Room, Trainer, TrainingSession)
from app.services import disruptions as svc
from app.services.errors import DomainError
from app.simulator.seed import KEEP_ON_RESET, data_hash

TABLES = [t.name for t in Base.metadata.sorted_tables if t.name not in KEEP_ON_RESET | {"audit_log"}]


def event(**kw) -> dict:
    base = {"event_type": "trainer_absent", "trainer_name": None, "room_name": None, "course_name": None,
            "driver_name": None, "start_date": "2026-03-08", "end_date": "2026-03-12", "time_of_day": None,
            "confidence": 0.9, "note": None}
    return {**base, **kw}


@pytest.fixture
def world(march):
    """Daniel Joseph's sessions on 8 to 12 Mar get 3 bookings each; one other session gets 2."""
    db = march
    daniel = db.scalars(select(Trainer).where(Trainer.name == "Daniel Joseph")).one()
    week = (TrainingSession.start >= datetime(2026, 3, 8), TrainingSession.start < datetime(2026, 3, 13))
    his = db.scalars(select(TrainingSession).where(TrainingSession.trainer_id == daniel.id, *week)).all()
    other = db.scalars(select(TrainingSession).where(TrainingSession.trainer_id != daniel.id, *week)
                       .order_by(TrainingSession.start)).first()
    drivers = db.scalars(select(Driver).where(Driver.is_active.is_(True)).order_by(Driver.id).limit(5)).all()
    for s in his:
        for d in drivers[:3]:
            db.add(Enrollment(driver_id=d.id, session_id=s.id))
    for d in drivers[3:5]:
        db.add(Enrollment(driver_id=d.id, session_id=other.id))
    db.commit()
    return {"db": db, "daniel": daniel, "his": his, "other": other, "drivers": drivers}


@pytest.fixture
def parse(world, fake_router):
    def run(events, text="message", available=True):
        script = {"parser": [{"events": events}]} if available else {"parser": []}
        _, router = fake_router(script, available=available)
        return svc.parse_and_store(world["db"], text, router.call)
    return run


@pytest.fixture
def spy(monkeypatch):
    calls = []
    real = svc.recompute_courses

    def wrapped(db, ids):
        calls.append(set(ids))
        return real(db, ids)

    monkeypatch.setattr(svc, "recompute_courses", wrapped)
    return calls


def statuses(db, ids):
    return {db.get(TrainingSession, i).status for i in ids}


def test_trainer_absent_previews_then_applies(world, parse, spy):
    db, his, other = world["db"], world["his"], world["other"]
    v = parse([event(trainer_name="Daniel Joseph", note="sick")], "Daniel is off sick 8 to 12 March")
    assert v["status"] == "parsed" and v["event_type"] == "trainer_absent"
    e = v["events"][0]
    assert e["entity"]["label"] == "Daniel Joseph" and e["n_sessions"] == len(his) and e["n_bookings"] == 3 * len(his)
    assert statuses(db, [s.id for s in his]) == {"scheduled"}           # nothing changed yet

    out = svc.confirm(db, v["id"], [])
    assert out["status"] == "applied" and out["applied"]["cancelled_sessions"] == len(his)
    assert out["applied"]["cancelled_bookings"] == 3 * len(his)
    assert statuses(db, [s.id for s in his]) == {"cancelled"}
    assert db.get(TrainingSession, other.id).status == "scheduled"
    booked = db.scalars(select(Enrollment.status).where(Enrollment.session_id.in_([s.id for s in his]))).all()
    assert set(booked) == {"cancelled"}
    block = db.scalars(select(ResourceBlock)).one()
    assert (block.kind, block.trainer_id, block.start_date, block.end_date) == (
        "trainer", world["daniel"].id, date(2026, 3, 8), date(2026, 3, 12))
    assert spy == [{s.course_id for s in his}]
    assert {a["course"] for a in out["alerts"]} == {db.get(Course, s.course_id).name for s in his}
    actors = {a.action: a.actor for a in db.scalars(select(AuditLog))}
    assert actors["disruption_parsed"] == "agent"
    assert actors["disruption_applied"] == "trainer" and actors["disruption_confirmed"] == "trainer"


def test_recompute_updates_the_course_alert(world, parse):
    db, his = world["db"], world["his"]
    course_id = his[0].course_id
    alert = Alert(course_id=course_id, status="open", risk_level="medium", shortfall_type="capacity_gap",
                  details={}, opened_at=datetime(2026, 2, 1), updated_at=datetime(2026, 2, 1))
    db.add(alert)
    db.commit()
    v = parse([event(trainer_name="Daniel Joseph")])
    svc.confirm(db, v["id"], [])
    db.refresh(alert)
    assert alert.updated_at == datetime(2026, 3, 1) and alert.details


def test_driver_absent_adds_absence_and_cancels_only_that_driver(world, parse):
    db, d = world["db"], world["drivers"][0]
    v = parse([event(event_type="driver_absent", driver_name=d.name)])
    assert v["events"][0]["status"] == "resolved", v["events"][0]
    svc.confirm(db, v["id"], [])
    absence = db.scalars(select(DriverAbsence).where(DriverAbsence.driver_id == d.id,
                                                     DriverAbsence.start_date == date(2026, 3, 8))).one()
    assert absence.end_date == date(2026, 3, 12)
    ids = [s.id for s in world["his"]] + [world["other"].id]
    in_range = Enrollment.session_id.in_(ids)
    mine = db.scalars(select(Enrollment.status).where(Enrollment.driver_id == d.id, in_range)).all()
    assert mine and set(mine) == {"cancelled"}
    others = db.scalars(select(Enrollment.status).where(Enrollment.driver_id != d.id, in_range)).all()
    assert set(others) == {"booked"}
    assert statuses(db, [s.id for s in world["his"]]) == {"scheduled"}


def test_two_events_in_one_message_are_both_applied(world, parse):
    db = world["db"]
    room = db.get(Room, world["other"].room_id)
    v = parse([event(trainer_name="Daniel Joseph"),
               event(event_type="room_closed", room_name=room.name, start_date=world["other"].start.date().isoformat(),
                     end_date=world["other"].start.date().isoformat())])
    assert v["event_type"] == "multiple" and len(v["events"]) == 2
    out = svc.confirm(db, v["id"], [])
    assert db.get(TrainingSession, world["other"].id).status == "cancelled"
    assert statuses(db, [s.id for s in world["his"]]) == {"cancelled"}
    assert sorted(b.kind for b in db.scalars(select(ResourceBlock))) == ["room", "trainer"]
    assert out["applied"]["blocks"] == 2


def test_reject_changes_nothing(world, parse):
    db = world["db"]
    v = parse([event(trainer_name="Daniel Joseph")])
    before = data_hash(db, [t for t in TABLES if t != "disruption_events"])
    out = svc.reject(db, v["id"])
    assert out["status"] == "rejected"
    assert data_hash(db, [t for t in TABLES if t != "disruption_events"]) == before
    with pytest.raises(DomainError) as e:
        svc.confirm(db, v["id"], [])
    assert e.value.code == "not_pending"


def test_unresolved_blocks_confirm_until_picked_or_skipped(world, parse):
    db = world["db"]
    v = parse([event(trainer_name="Zork Blah"), event(event_type="driver_absent", driver_name="Ahmed")])
    assert v["status"] == "needs_confirmation"
    assert [e["status"] for e in v["events"]] == ["unresolved", "needs_confirmation"]
    with pytest.raises(DomainError) as e:
        svc.confirm(db, v["id"], [])
    assert e.value.code == "unresolved"
    with pytest.raises(DomainError) as e:
        svc.confirm(db, v["id"], [{"index": 0, "skip": True}, {"index": 1, "skip": True}])
    assert e.value.code == "nothing_to_apply"
    ahmed = v["events"][1]["match"]["candidates"][0]["key"]
    out = svc.confirm(db, v["id"], [{"index": 0, "skip": True}, {"index": 1, "key": ahmed}])
    assert out["status"] == "applied" and [e["status"] for e in out["events"]] == ["skipped", "resolved"]
    assert db.scalars(select(DriverAbsence).where(DriverAbsence.driver_id == ahmed,
                                                  DriverAbsence.start_date == date(2026, 3, 8))).one()


def test_confirm_is_refused_during_a_planner_run(world, parse):
    db = world["db"]
    v = parse([event(trainer_name="Daniel Joseph")])
    alert = Alert(course_id=world["his"][0].course_id, status="planning", risk_level="high",
                  shortfall_type="capacity_gap", details={}, opened_at=datetime(2026, 2, 1),
                  updated_at=datetime(2026, 2, 1))
    db.add(alert)
    db.flush()
    db.add(PlannerRun(alert_id=alert.id, status="running"))
    db.commit()
    with pytest.raises(DomainError) as e:
        svc.confirm(db, v["id"], [])
    assert e.value.code == "planner_running"
    assert statuses(db, [s.id for s in world["his"]]) == {"scheduled"}


def test_failed_parse_is_stored_and_can_be_rejected(world, parse):
    db = world["db"]
    v = parse([], available=False)
    assert v["status"] == "failed" and "manual form" in v["error"] and v["events"] == []
    assert svc.reject(db, v["id"])["status"] == "rejected"


def test_manual_form_previews_and_applies_without_ai(world):
    db, s = world["db"], world["his"][0]
    v = svc.create_manual(db, {"event_type": "session_cancelled", "session_id": s.id})
    assert v["status"] == "parsed" and v["manual"] and v["events"][0]["n_bookings"] == 3
    svc.confirm(db, v["id"], [])
    assert db.get(TrainingSession, s.id).status == "cancelled"
    t = svc.create_manual(db, {"event_type": "trainer_absent", "trainer_id": world["daniel"].id,
                               "start_date": date(2026, 3, 8), "end_date": date(2026, 3, 12)})
    assert t["events"][0]["n_sessions"] == len(world["his"]) - 1     # the cancelled one no longer counts
    with pytest.raises(DomainError):
        svc.create_manual(db, {"event_type": "room_closed", "start_date": date(2026, 3, 8)})
    assert db.scalar(select(DisruptionEvent.id).where(DisruptionEvent.raw_text.is_not(None))) is None
