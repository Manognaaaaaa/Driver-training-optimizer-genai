"""Google Calendar sync (Phase 11): send the calendar outbox to one Google Calendar.

Rows are queued by services/calendar_outbox.py (approved plans and manual edits only). This module turns
each pending row into one Google call:
- create: insert an event with an id derived from the session, store it as session.google_event_id
- update: patch time, room and booked count (an update for a session with no event yet inserts it)
- delete: delete the event (already gone counts as done)

Idempotent: the event id is fixed per session and calendar, so a retry, a second worker or a repeated
create can never make a second event. Google's "already exists" (409) on insert becomes a patch, which
also brings back an event that was deleted earlier.

Retries: up to MAX_ATTEMPTS tries per row with 1, 2, 4, 8 seconds between them, then the row is failed
with the error. A 4xx other than 409 or 429 fails at once, since retrying cannot help.

Dry run: with CALENDAR_SYNC_ENABLED=false, or no credentials file, or no calendar id, rows are marked
done with note "dry_run" and the event that would have been sent is stored and logged. Google is never
called.
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.live.bus import publish_after_commit
from app.config import BACKEND_DIR, Settings, get_settings
from app.models import CalendarOutbox, Course, Depot, Enrollment, Room, Trainer, TrainingSession
from app.models._common import wall_clock_now
from app.services import audit

log = logging.getLogger("calendar_sync")

MAX_ATTEMPTS = 5
TIMEZONE = "Asia/Dubai"
SCOPES = ["https://www.googleapis.com/auth/calendar.events"]
FOOTER = "Created by Training Optimiser"
_lock = threading.Lock()


class CalendarError(Exception):
    def __init__(self, status: int | None, message: str):
        super().__init__(message)
        self.status = status

    @property
    def retryable(self) -> bool:
        return self.status is None or self.status == 429 or self.status >= 500


class CalendarClient(Protocol):
    def insert(self, event_id: str, body: dict[str, Any]) -> None: ...
    def patch(self, event_id: str, body: dict[str, Any]) -> None: ...
    def delete(self, event_id: str) -> None: ...


class GoogleCalendarClient:
    """Service-account client for one calendar. The calendar must be shared with the account's email."""

    def __init__(self, credentials_file: Path, calendar_id: str):
        from google.oauth2 import service_account
        from googleapiclient.discovery import build

        creds = service_account.Credentials.from_service_account_file(str(credentials_file), scopes=SCOPES)
        self.events = build("calendar", "v3", credentials=creds, cache_discovery=False).events()
        self.calendar_id = calendar_id

    def _run(self, request) -> None:
        from googleapiclient.errors import HttpError
        try:
            request.execute(num_retries=0)
        except HttpError as exc:
            raise CalendarError(exc.resp.status, f"Google Calendar {exc.resp.status}: {exc.reason}") from exc
        except OSError as exc:  # network problems are worth another try
            raise CalendarError(None, f"network: {exc}") from exc

    def insert(self, event_id: str, body: dict[str, Any]) -> None:
        self._run(self.events.insert(calendarId=self.calendar_id, body={**body, "id": event_id}))

    def patch(self, event_id: str, body: dict[str, Any]) -> None:
        self._run(self.events.patch(calendarId=self.calendar_id, eventId=event_id,
                                    body={**body, "status": "confirmed"}))

    def delete(self, event_id: str) -> None:
        self._run(self.events.delete(calendarId=self.calendar_id, eventId=event_id))


# ---- mode --------------------------------------------------------------------------------------

@dataclass(frozen=True)
class Mode:
    live: bool
    reason: str          # why dry run, or "" when live


def credentials_path(settings: Settings) -> Path:
    p = Path(settings.GOOGLE_SERVICE_ACCOUNT_FILE)
    return p if p.is_absolute() else BACKEND_DIR / p


def sync_mode(settings: Settings | None = None) -> Mode:
    settings = settings or get_settings()
    if not settings.CALENDAR_SYNC_ENABLED:
        return Mode(False, "CALENDAR_SYNC_ENABLED is false")
    if not settings.GOOGLE_CALENDAR_ID:
        return Mode(False, "GOOGLE_CALENDAR_ID is not set")
    if not credentials_path(settings).is_file():
        return Mode(False, "the service account file is missing")
    return Mode(True, "")


# ---- event body --------------------------------------------------------------------------------

def event_id(session_id: int, calendar_id: str) -> str:
    """Google event ids use base32hex characters (0-9, a-v). Fixed per session and calendar."""
    tag = hashlib.sha1(calendar_id.encode()).hexdigest()[:8]
    return f"to{session_id:06d}c{tag}"


def event_body(db: Session, s: TrainingSession) -> dict[str, Any]:
    course = db.get(Course, s.course_id)
    trainer = db.get(Trainer, s.trainer_id)
    room = db.get(Room, s.room_id)
    depot = db.get(Depot, room.depot_id) if room else None
    booked = db.scalar(select(func.count()).where(Enrollment.session_id == s.id,
                                                  Enrollment.status.in_(("booked", "attended", "no_show")))) or 0
    where = f"{room.name}, {depot.name} depot" if room and depot else (room.name if room else "")
    return {
        "summary": f"{course.name} with {trainer.name}",
        "location": where,
        "description": f"Booked: {booked} of {s.capacity} drivers\n{FOOTER}",
        "start": {"dateTime": s.start.isoformat(timespec="seconds"), "timeZone": TIMEZONE},
        "end": {"dateTime": s.end.isoformat(timespec="seconds"), "timeZone": TIMEZONE},
    }


# ---- processing --------------------------------------------------------------------------------

@dataclass
class SyncResult:
    mode: str
    done: int = 0
    failed: int = 0
    dry_run: int = 0
    skipped: int = 0
    rows: list[dict[str, Any]] = field(default_factory=list)

    def counts(self) -> dict[str, Any]:
        return {"mode": self.mode, "done": self.done, "failed": self.failed, "dry_run": self.dry_run,
                "skipped": self.skipped}


def _upsert(client: CalendarClient, eid: str, body: dict[str, Any]) -> None:
    try:
        client.insert(eid, body)
    except CalendarError as exc:
        if exc.status != 409:
            raise
        client.patch(eid, body)          # already there (a retry, or deleted earlier): bring it up to date


def _send(db: Session, client: CalendarClient, row: CalendarOutbox, s: TrainingSession, eid: str,
          body: dict[str, Any] | None) -> None:
    if row.action == "delete":
        try:
            client.delete(s.google_event_id or eid)
        except CalendarError as exc:
            if exc.status not in (404, 410):     # already gone is fine
                raise
        s.google_event_id = None
        return
    if row.action == "update" and s.google_event_id:
        try:
            client.patch(s.google_event_id, body)
            return
        except CalendarError as exc:
            if exc.status not in (404, 410):     # the event was removed by hand: make it again
                raise
    _upsert(client, eid, body)
    s.google_event_id = eid


def process_outbox(db: Session, client: CalendarClient | None = None, sleep: Callable[[float], None] = time.sleep,
                   settings: Settings | None = None, limit: int = 500) -> SyncResult:
    """Send every pending row, oldest first. With no client given, uses Google when configured, else dry run."""
    settings = settings or get_settings()
    mode = sync_mode(settings) if client is None else Mode(True, "")
    with _lock:
        if client is None and mode.live:
            client = GoogleCalendarClient(credentials_path(settings), settings.GOOGLE_CALENDAR_ID)
        out = SyncResult(mode="live" if mode.live else "dry_run")
        calendar_id = settings.GOOGLE_CALENDAR_ID or "dry-run"
        rows = db.scalars(select(CalendarOutbox).where(CalendarOutbox.status == "pending")
                          .order_by(CalendarOutbox.id).limit(limit)).all()
        for row in rows:
            _process_row(db, row, client if mode.live else None, sleep, calendar_id, out, mode)
            db.commit()
        if rows:
            audit.record(db, "calendar_synced", "calendar_outbox", None, actor="system", **out.counts(),
                         reason=mode.reason or None)
            publish_after_commit(db, "calendar_synced", **out.counts())
            db.commit()
        return out


def _process_row(db: Session, row: CalendarOutbox, client: CalendarClient | None, sleep, calendar_id: str,
                 out: SyncResult, mode: Mode) -> None:
    s = db.get(TrainingSession, row.session_id)
    eid = s.google_event_id or event_id(s.id, calendar_id)
    skip = (row.action in ("create", "update") and s.status == "cancelled")
    body = None if row.action == "delete" or skip else event_body(db, s)
    row.payload = {"action": row.action, "event_id": eid, **({"event": body} if body else {})}
    row.processed_at = wall_clock_now()
    if skip:
        row.status, row.note = "done", "skipped: the session was cancelled"
        out.skipped += 1
        return
    if client is None:
        row.status, row.note = "done", "dry_run"
        log.info("calendar dry run (%s): %s %s %s", mode.reason, row.action, eid, body or "")
        out.dry_run += 1
        out.rows.append(row.payload)
        return
    while row.attempts < MAX_ATTEMPTS:
        row.attempts += 1
        try:
            _send(db, client, row, s, eid, body)
        except CalendarError as exc:
            row.last_error = str(exc)[:500]
            if not exc.retryable or row.attempts >= MAX_ATTEMPTS:
                row.status = "failed"
                out.failed += 1
                return
            sleep(2 ** (row.attempts - 1))
            continue
        row.status, row.last_error, row.note = "done", None, None
        out.done += 1
        out.rows.append(row.payload)
        return
    row.status = "failed"
    out.failed += 1


def sync_in_background(session_factory: Callable[[], Session]) -> None:
    """Background task after an approval or a sim advance: its own session, never raises."""
    try:
        with session_factory() as db:
            process_outbox(db)
    except Exception:  # noqa: BLE001 - a calendar problem must never break the request that queued it
        log.exception("calendar sync failed")


# ---- views -------------------------------------------------------------------------------------

def outbox_view(db: Session, limit: int = 20) -> dict[str, Any]:
    mode = sync_mode()
    counts = dict(db.execute(select(CalendarOutbox.status, func.count()).group_by(CalendarOutbox.status)).all())
    rows = db.execute(select(CalendarOutbox, TrainingSession, Course.name)
                      .join(TrainingSession, TrainingSession.id == CalendarOutbox.session_id)
                      .join(Course, Course.id == TrainingSession.course_id)
                      .order_by(CalendarOutbox.id.desc()).limit(limit)).all()
    return {
        "mode": "live" if mode.live else "dry_run", "reason": mode.reason or None,
        "counts": {k: counts.get(k, 0) for k in ("pending", "done", "failed")},
        "items": [{
            "id": r.id, "action": r.action, "status": r.status, "attempts": r.attempts, "error": r.last_error,
            "note": r.note, "created_at": r.created_at, "processed_at": r.processed_at, "course": course,
            "session_start": s.start, "session_status": s.status, "on_calendar": bool(s.google_event_id),
            "event": (r.payload or {}).get("event"),
        } for r, s, course in rows],
    }
