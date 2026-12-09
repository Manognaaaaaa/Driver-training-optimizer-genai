"""Phase 11 calendar sync with a fake Google client: idempotency, retries, failure, dry run, delete."""

from __future__ import annotations

from typing import Any

import pytest
from sqlalchemy import select

from app.config import Settings
from app.models import AuditLog, CalendarOutbox, TrainingSession
from app.services.calendar_outbox import enqueue
from app.services.calendar_sync import FOOTER, MAX_ATTEMPTS, CalendarError, event_id, process_outbox, sync_mode
from app.simulator.seed import seed_database

LIVE = Settings(_env_file=None, CALENDAR_SYNC_ENABLED=True, GOOGLE_CALENDAR_ID="sandbox@group.calendar.google.com")


class FakeCalendar:
    """Keeps events in a dict like Google does: insert of an existing id is a 409."""

    def __init__(self, fail: list[CalendarError] | None = None):
        self.events: dict[str, dict[str, Any]] = {}
        self.calls: list[tuple[str, str]] = []
        self.fail = list(fail or [])

    def _maybe_fail(self):
        if self.fail:
            raise self.fail.pop(0)

    def insert(self, event_id, body):
        self.calls.append(("insert", event_id))
        self._maybe_fail()
        if event_id in self.events:
            raise CalendarError(409, "duplicate")
        self.events[event_id] = dict(body)

    def patch(self, event_id, body):
        self.calls.append(("patch", event_id))
        self._maybe_fail()
        if event_id not in self.events:
            raise CalendarError(404, "not found")
        self.events[event_id].update(body)

    def delete(self, event_id):
        self.calls.append(("delete", event_id))
        self._maybe_fail()
        if self.events.pop(event_id, None) is None:
            raise CalendarError(410, "gone")


@pytest.fixture
def world(db):
    seed_database(db, 42)
    db.commit()
    s = db.scalars(select(TrainingSession).where(TrainingSession.status == "scheduled")
                   .order_by(TrainingSession.start.desc())).first()
    return db, s


def sync(db, client, sleeps=None):
    return process_outbox(db, client=client, sleep=(sleeps.append if sleeps is not None else lambda s: None),
                          settings=LIVE)


def test_create_builds_the_event_and_is_idempotent(world):
    db, s = world
    cal = FakeCalendar()
    enqueue(db, s.id, "create")
    db.commit()
    assert sync(db, cal).done == 1
    eid = event_id(s.id, LIVE.GOOGLE_CALENDAR_ID)
    assert s.google_event_id == eid and list(cal.events) == [eid]
    ev = cal.events[eid]
    assert " with " in ev["summary"] and "depot" in ev["location"]
    assert ev["description"].startswith("Booked: ") and FOOTER in ev["description"]
    assert ev["start"]["timeZone"] == "Asia/Dubai" and ev["start"]["dateTime"] == s.start.isoformat()

    enqueue(db, s.id, "create")                        # a second create for the same session
    db.commit()
    sync(db, cal)
    assert list(cal.events) == [eid] and cal.calls[-1] == ("patch", eid)


def test_an_existing_event_id_is_patched_not_duplicated(world):
    db, s = world
    eid = event_id(s.id, LIVE.GOOGLE_CALENDAR_ID)
    cal = FakeCalendar()
    cal.events[eid] = {"summary": "old"}               # e.g. made by an earlier run that crashed before commit
    enqueue(db, s.id, "create")
    db.commit()
    assert sync(db, cal).done == 1
    assert len(cal.events) == 1 and cal.events[eid]["summary"] != "old"


def test_retry_then_success(world):
    db, s = world
    cal = FakeCalendar(fail=[CalendarError(503, "busy"), CalendarError(None, "network")])
    enqueue(db, s.id, "create")
    db.commit()
    sleeps: list[float] = []
    assert sync(db, cal, sleeps).done == 1
    row = db.scalars(select(CalendarOutbox)).one()
    assert row.status == "done" and row.attempts == 3 and row.last_error is None and sleeps == [1, 2]


def test_retries_then_failed_with_the_error(world):
    db, s = world
    cal = FakeCalendar(fail=[CalendarError(500, f"boom {i}") for i in range(10)])
    enqueue(db, s.id, "create")
    db.commit()
    sleeps: list[float] = []
    assert sync(db, cal, sleeps).failed == 1
    row = db.scalars(select(CalendarOutbox)).one()
    assert row.status == "failed" and row.attempts == MAX_ATTEMPTS and "boom 4" in row.last_error
    assert sleeps == [1, 2, 4, 8] and s.google_event_id is None


def test_a_client_error_fails_at_once(world):
    db, s = world
    cal = FakeCalendar(fail=[CalendarError(403, "forbidden: calendar not shared")])
    enqueue(db, s.id, "create")
    db.commit()
    sync(db, cal)
    row = db.scalars(select(CalendarOutbox)).one()
    assert row.status == "failed" and row.attempts == 1 and "not shared" in row.last_error


def test_delete_removes_the_event(world):
    db, s = world
    cal = FakeCalendar()
    enqueue(db, s.id, "create")
    db.commit()
    sync(db, cal)
    s.status = "cancelled"
    enqueue(db, s.id, "delete")
    db.commit()
    assert sync(db, cal).done == 1
    assert cal.events == {} and s.google_event_id is None


def test_dry_run_marks_done_and_never_calls_google(world):
    db, s = world
    assert not sync_mode(Settings(_env_file=None, CALENDAR_SYNC_ENABLED=False)).live
    assert not sync_mode(Settings(_env_file=None, CALENDAR_SYNC_ENABLED=True, GOOGLE_CALENDAR_ID="x",
                                  GOOGLE_SERVICE_ACCOUNT_FILE="/nonexistent/sa.json")).live
    enqueue(db, s.id, "create")
    db.commit()
    out = process_outbox(db, settings=Settings(_env_file=None, CALENDAR_SYNC_ENABLED=False))
    assert out.mode == "dry_run" and out.dry_run == 1
    row = db.scalars(select(CalendarOutbox)).one()
    assert row.status == "done" and row.note == "dry_run" and row.payload["event"]["summary"]
    assert s.google_event_id is None
    log = db.scalars(select(AuditLog).where(AuditLog.action == "calendar_synced")).one()
    assert log.details["dry_run"] == 1


def test_outbox_api(client):
    assert client.post("/api/sim/reset", json={"seed": 42}).status_code == 200
    r = client.get("/api/calendar/outbox").json()
    assert r["mode"] in ("dry_run", "live") and r["counts"] == {"pending": 0, "done": 0, "failed": 0}
    assert client.post("/api/calendar/sync").json()["done"] == 0
