"""Phase 11 live updates: events go out only after commit, cross threads, and stream over SSE."""

from __future__ import annotations

import asyncio
import json
import threading
import time

import pytest

from app.live.bus import EventBus, bus, publish_after_commit
from app.models import SimState


@pytest.fixture
def seen():
    """Every event the shared bus publishes during the test."""
    return events_since(last_id())


def last_id() -> int:
    return bus.recent[-1]["id"] if bus.recent else 0


def events_since(start: int):
    return lambda: [e for e in list(bus.recent) if e["id"] > start]


def test_published_only_after_commit(db, seen):
    publish_after_commit(db, "sim_advanced", days=1)
    db.flush()
    assert seen() == []                                  # flushed but not committed: nothing yet
    db.commit()
    assert [e["type"] for e in seen()] == ["sim_advanced"] and seen()[0]["data"] == {"days": 1}


def test_rollback_publishes_nothing(db, seen):
    publish_after_commit(db, "alert_changed", alert_id=1)
    db.rollback()
    db.commit()
    assert seen() == []


def test_unknown_event_type_is_refused(db):
    with pytest.raises(ValueError):
        publish_after_commit(db, "something_else")


def test_a_publish_from_another_thread_reaches_an_async_subscriber():
    b = EventBus()

    async def main():
        sub = b.subscribe()
        t = threading.Thread(target=lambda: b.publish("plan_approved", course="First Aid"))
        t.start()
        ev = await asyncio.wait_for(sub.queue.get(), 2)
        t.join()
        b.unsubscribe(sub)
        return ev

    ev = asyncio.run(main())
    assert ev["type"] == "plan_approved" and ev["data"]["course"] == "First Aid" and b.subscribers == 0


def test_sse_stream_sends_hello_then_a_published_event(client):
    def publish_when_listening():
        for _ in range(200):
            if bus.subscribers:
                break
            time.sleep(0.01)
        bus.publish("calendar_synced", done=2)

    t = threading.Thread(target=publish_when_listening)
    t.start()
    with client.stream("GET", "/api/live/stream", params={"max_events": 2}) as r:
        assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
        body = "".join(r.iter_text())
    t.join()
    events = [json.loads(line[6:]) for line in body.splitlines() if line.startswith("data: ")]
    assert [e["type"] for e in events] == ["hello", "calendar_synced"] and events[1]["data"] == {"done": 2}
    assert bus.subscribers == 0


def test_sim_reset_and_advance_publish(client, seen):
    client.post("/api/sim/reset", json={"seed": 42})
    for _ in range(3):
        client.post("/api/sim/advance", json={"days": 28})
    types = [e["type"] for e in seen()]
    assert types[0] == "sim_advanced" and types.count("sim_advanced") == 4
    assert "alert_changed" in types and "reminders_created" in types
    opened = [e for e in seen() if e["type"] == "alert_changed" and e["data"]["change"] == "opened"]
    assert opened and all(e["data"]["notify"] and e["data"]["course"] for e in opened)
