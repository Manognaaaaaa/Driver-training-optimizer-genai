"""Drivers, trainers, rooms, courses and depots through the API (seed 42, in-memory)."""

from datetime import datetime

import pytest
from sqlalchemy import select

from app.models import AuditLog, Driver, Enrollment, TrainingSession
from app.simulator.seed import seed_database


@pytest.fixture
def api(client, db):
    seed_database(db, 42)
    return client


def audits(db, action):
    db.expire_all()
    return db.scalars(select(AuditLog).where(AuditLog.action == action)).all()


def depot_id(api, name="Al Quoz"):
    return next(d["id"] for d in api.get("/api/depots").json() if d["name"] == name)


# ---- drivers ------------------------------------------------------------------------------------

def test_driver_list_pagination_and_search(api):
    page = api.get("/api/drivers?limit=10&offset=290").json()
    assert page["total"] == 300 and len(page["items"]) == 10 and page["offset"] == 290
    assert page["items"][-1]["employee_code"] == "D0300"
    hit = api.get("/api/drivers?search=d0001").json()
    assert hit["total"] == 1 and hit["items"][0]["employee_code"] == "D0001"


def test_driver_filters_and_sort(api):
    night = api.get("/api/drivers?shift=night&limit=200").json()
    assert night["total"] == 96 and all(d["shift"] == "night" for d in night["items"])
    jebel = api.get(f"/api/drivers?depot_id={depot_id(api, 'Jebel Ali')}&active=true&limit=200").json()
    assert all(d["depot_name"] == "Jebel Ali" and d["is_active"] for d in jebel["items"])
    by_name = api.get("/api/drivers?sort=name&order=desc&limit=5").json()["items"]
    assert [d["name"] for d in by_name] == sorted((d["name"] for d in by_name), reverse=True)
    bad = api.get("/api/drivers?sort=nationality")
    assert bad.status_code == 422 and bad.json()["code"] == "bad_sort"


def test_driver_create_update_delete_with_audit(api, db):
    body = {"employee_code": "D9001", "name": "Test Driver", "nationality": "Not recorded", "shift": "day",
            "depot_id": depot_id(api), "hire_date": "2024-02-01"}
    r = api.post("/api/drivers", json=body)
    assert r.status_code == 201
    new_id = r.json()["id"]
    assert api.post("/api/drivers", json=body).json()["code"] == "duplicate_code"

    r = api.patch(f"/api/drivers/{new_id}", json={"shift": "night"})
    assert r.status_code == 200 and r.json()["shift"] == "night"
    assert api.delete(f"/api/drivers/{new_id}").status_code == 204
    assert api.get(f"/api/drivers/{new_id}").status_code == 404

    for action in ("driver_created", "driver_updated", "driver_deleted"):
        rows = audits(db, action)
        assert len(rows) == 1 and rows[0].actor == "trainer" and rows[0].entity_id == new_id
    assert audits(db, "driver_updated")[0].details["changes"] == {"shift": ["day", "night"]}


def test_delete_driver_with_future_booking_is_blocked_then_deactivate(api, db):
    booked = db.scalars(select(Enrollment.driver_id).where(Enrollment.status == "booked")).first()
    r = api.delete(f"/api/drivers/{booked}")
    assert r.status_code == 409 and r.json()["code"] == "has_future_bookings"
    r = api.patch(f"/api/drivers/{booked}", json={"is_active": False})
    assert r.status_code == 200 and r.json()["is_active"] is False


def test_driver_detail_and_absences(api, db):
    booked = db.scalars(select(Enrollment.driver_id).where(Enrollment.status == "booked")).first()
    detail = api.get(f"/api/drivers/{booked}").json()
    assert detail["upcoming"] and detail["completed"] == []
    assert "nationality" in detail  # shown to trainers; never sent to an LLM

    r = api.post(f"/api/drivers/{booked}/absences",
                 json={"start_date": "2026-02-02", "end_date": "2026-02-03", "reason": "Medical leave"})
    assert r.status_code == 201
    absence = r.json()["id"]
    assert [a["id"] for a in api.get(f"/api/drivers/{booked}/absences").json()] == [absence]
    bad = api.post(f"/api/drivers/{booked}/absences",
                   json={"start_date": "2026-02-05", "end_date": "2026-02-03", "reason": "x"})
    assert bad.status_code == 422 and bad.json()["code"] == "bad_dates"
    assert api.delete(f"/api/drivers/{booked}/absences/{absence}").status_code == 204
    assert len(audits(db, "absence_created")) == 1 and len(audits(db, "absence_deleted")) == 1


def test_driver_with_history_cannot_be_deleted(api, db):
    d = db.scalars(select(Driver).where(Driver.is_active.is_(True))).first()
    api.post(f"/api/drivers/{d.id}/absences",
             json={"start_date": "2026-01-05", "end_date": "2026-01-05", "reason": "Unwell"})
    # Remove any bookings so only the absence remains as history.
    for e in db.scalars(select(Enrollment).where(Enrollment.driver_id == d.id)):
        db.delete(e)
    db.commit()
    r = api.delete(f"/api/drivers/{d.id}")
    assert r.status_code == 409 and r.json()["code"] == "has_history"


# ---- trainers -----------------------------------------------------------------------------------

def test_trainer_crud_with_courses(api, db):
    courses = api.get("/api/courses?limit=10").json()["items"]
    ids = [c["id"] for c in courses[:2]]
    r = api.post("/api/trainers", json={"name": "New Trainer", "course_ids": ids})
    assert r.status_code == 201 and r.json()["course_ids"] == sorted(ids)
    tid = r.json()["id"]
    r = api.patch(f"/api/trainers/{tid}", json={"course_ids": ids[:1], "max_sessions_per_week": 3})
    assert r.json()["course_ids"] == ids[:1] and r.json()["max_sessions_per_week"] == 3
    filtered = api.get(f"/api/trainers?course_id={ids[0]}&limit=50").json()["items"]
    assert tid in [t["id"] for t in filtered]
    assert api.delete(f"/api/trainers/{tid}").status_code == 204
    assert len(audits(db, "trainer_created")) == 1 and len(audits(db, "trainer_deleted")) == 1


def test_delete_trainer_with_future_sessions_is_blocked(api, db):
    s = db.scalars(select(TrainingSession).where(TrainingSession.start > datetime(2026, 2, 1))).first()
    r = api.delete(f"/api/trainers/{s.trainer_id}")
    assert r.status_code == 409 and r.json()["code"] == "has_future_bookings"
    assert api.get(f"/api/trainers/{s.trainer_id}").json()["upcoming"]


# ---- rooms and courses --------------------------------------------------------------------------

def test_room_crud_and_in_use(api, db):
    r = api.post("/api/rooms", json={"name": "Al Quoz Room C", "depot_id": depot_id(api), "capacity": 8})
    assert r.status_code == 201
    rid = r.json()["id"]
    assert api.patch(f"/api/rooms/{rid}", json={"capacity": 10}).json()["capacity"] == 10
    assert api.delete(f"/api/rooms/{rid}").status_code == 204

    used = db.scalars(select(TrainingSession.room_id)).first()
    r = api.delete(f"/api/rooms/{used}")
    assert r.status_code == 409 and r.json()["code"] == "in_use"
    r = api.patch(f"/api/rooms/{used}", json={"capacity": 2})
    assert r.status_code == 409 and r.json()["code"] == "room_too_small"


def test_course_crud_with_target(api, db):
    page = api.get("/api/courses").json()
    assert page["total"] == 6 and all(c["target"] > 0 for c in page["items"])
    r = api.post("/api/courses", json={"code": "WS", "name": "Winter Safety", "duration_hours": 2,
                                       "default_capacity": 10, "target": 50})
    assert r.status_code == 201 and r.json()["target"] == 50
    cid = r.json()["id"]
    r = api.patch(f"/api/courses/{cid}", json={"target": 60, "name": "Winter Driving"})
    assert r.json()["target"] == 60 and r.json()["name"] == "Winter Driving"
    assert audits(db, "course_updated")[0].details["changes"]["target"] == [50, 60]
    assert api.delete(f"/api/courses/{cid}").status_code == 204
    in_use = page["items"][0]["id"]
    assert api.delete(f"/api/courses/{in_use}").json()["code"] == "in_use"


def test_missing_records_return_404_with_code(api):
    for path in ("/api/drivers/99999", "/api/trainers/99999", "/api/rooms/99999", "/api/courses/99999"):
        r = api.get(path)
        assert r.status_code == 404 and r.json()["code"] == "not_found"


def test_seed_fixture_is_not_changed_by_reads(api, db):
    before = db.scalar(select(AuditLog.id).order_by(AuditLog.id.desc()))
    api.get("/api/drivers")
    api.get("/api/trainers")
    api.get("/api/drivers/1")
    assert db.scalar(select(AuditLog.id).order_by(AuditLog.id.desc())) == before
