"""Live updates (Phase 11): an in-process event bus that feeds Server-Sent Events.

Code never publishes directly while it still has uncommitted changes. It calls
`publish_after_commit(db, type, **data)`, which parks the event on the session; a SQLAlchemy after_commit
listener sends it once the commit has gone through, and a rollback throws it away. So a browser that
refetches on an event always sees the data the event talks about.

`publish` is thread-safe: request threads, the planner's background thread and the calendar sync all
publish into the asyncio queues of the open streams with call_soon_threadsafe.

In-process only: it assumes one server process (uvicorn with a single worker), which is how this app runs.
"""

from __future__ import annotations

import asyncio
import itertools
import json
import threading
from collections import deque
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import event
from sqlalchemy.orm import Session

EVENT_TYPES = ("hello", "sim_advanced", "alert_changed", "planner_progress", "plan_approved",
               "disruption_applied", "reminders_created", "calendar_synced")
QUEUE_SIZE = 200
_PENDING_KEY = "live_events"


@dataclass(eq=False)
class Subscriber:
    loop: asyncio.AbstractEventLoop
    queue: asyncio.Queue


class EventBus:
    def __init__(self) -> None:
        self._subs: set[Subscriber] = set()
        self._lock = threading.Lock()
        self._ids = itertools.count(1)
        self.recent: deque[dict[str, Any]] = deque(maxlen=500)   # for tests and debugging

    def subscribe(self) -> Subscriber:
        sub = Subscriber(asyncio.get_running_loop(), asyncio.Queue(maxsize=QUEUE_SIZE))
        with self._lock:
            self._subs.add(sub)
        return sub

    def unsubscribe(self, sub: Subscriber) -> None:
        with self._lock:
            self._subs.discard(sub)

    @property
    def subscribers(self) -> int:
        with self._lock:
            return len(self._subs)

    def make(self, type_: str, data: dict[str, Any]) -> dict[str, Any]:
        if type_ not in EVENT_TYPES:
            raise ValueError(f"unknown live event {type_!r}")
        return {"id": next(self._ids), "type": type_, "data": json.loads(json.dumps(data, default=str)),
                "at": datetime.now().isoformat(timespec="seconds")}   # a real timestamp, like created_at

    def publish(self, type_: str, **data: Any) -> dict[str, Any]:
        ev = self.make(type_, data)
        self.recent.append(ev)
        with self._lock:
            subs = list(self._subs)
        for sub in subs:
            try:
                sub.loop.call_soon_threadsafe(_offer, sub.queue, ev)
            except RuntimeError:            # that stream's loop has closed
                self.unsubscribe(sub)
        return ev


def _offer(queue: asyncio.Queue, ev: dict[str, Any]) -> None:
    try:
        queue.put_nowait(ev)
    except asyncio.QueueFull:              # a stalled browser misses events; it refetches when it reconnects
        pass


bus = EventBus()


# ---- publish after commit ----------------------------------------------------------------------

def publish_after_commit(db: Session, type_: str, **data: Any) -> None:
    """Send this event once `db` commits; drop it if `db` rolls back."""
    bus.make(type_, {})                    # fail fast on a typo in the event type
    if not db.in_transaction():
        db.begin()                         # so a rollback before the next commit also drops this event
    db.info.setdefault(_PENDING_KEY, []).append((type_, data))


@event.listens_for(Session, "after_commit")
def _send_pending(session: Session) -> None:
    pending = session.info.pop(_PENDING_KEY, None)
    for type_, data in pending or []:
        bus.publish(type_, **data)


@event.listens_for(Session, "after_rollback")
def _drop_pending(session: Session) -> None:
    session.info.pop(_PENDING_KEY, None)


def alert_changed(db: Session, alert, change: str, notify: bool = False) -> None:
    """One alert changed. notify=True asks open browsers for a toast (kept for big moments only)."""
    from app.models import Course
    course = db.get(Course, alert.course_id)
    publish_after_commit(db, "alert_changed", alert_id=alert.id, course=course.name if course else None,
                         change=change, status=alert.status, risk_level=alert.risk_level, notify=notify)


def sse_format(ev: dict[str, Any]) -> str:
    return f"id: {ev['id']}\ndata: {json.dumps(ev)}\n\n"
