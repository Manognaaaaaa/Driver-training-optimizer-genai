"""Training sessions: list, detail, create, edit, cancel, and the calendar feed.

Creating or editing a session checks every new-session rule in CLAUDE.md section 6 and raises a
409 with its own code: off_grid_slot, lead_time, trainer_inactive, trainer_not_qualified,
trainer_away, trainer_busy, trainer_weekly_limit, room_closed, room_busy, room_too_small.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session

from app.models import (Course, Depot, Driver, Enrollment, ResourceBlock, Room, Trainer, TrainerCourse,
                        TrainingSession)
from app.schemas.scheduling import RosterRow, SessionDetail, SessionIn, SessionOut, SessionPatch
from app.services import audit
from app.services.calendar_outbox import enqueue, enqueue_if_synced
from app.services.common import get_or_404, sim_now
from app.services.errors import conflict
from app.services.pagination import PageParams, paginate
from app.simulator import rules

SORTABLE = {"start": TrainingSession.start, "course": Course.name, "trainer": Trainer.name,
            "room": Room.name, "status": TrainingSession.status, "capacity": TrainingSession.capacity}
COUNTED = ("booked", "attended", "no_show")  # bookings that hold a seat


def _fmt(dt: datetime) -> str:
    return f"{dt:%a} {dt.day} {dt:%b}, {dt:%H:%M}"


# ---- reading ------------------------------------------------------------------------------------

def _base_stmt():
    return (select(TrainingSession, Course.name, Trainer.name, Room.name, Depot.id, Depot.name)
            .join(Course, Course.id == TrainingSession.course_id)
            .join(Trainer, Trainer.id == TrainingSession.trainer_id)
            .join(Room, Room.id == TrainingSession.room_id)
            .join(Depot, Depot.id == Room.depot_id))


def _booked_counts(db: Session, session_ids: list[int]) -> dict[int, int]:
    if not session_ids:
        return {}
    rows = db.execute(select(Enrollment.session_id, func.count()).where(
        Enrollment.session_id.in_(session_ids), Enrollment.status.in_(COUNTED)).group_by(Enrollment.session_id))
    return dict(rows.all())


def _outs(db: Session, rows) -> list[SessionOut]:
    counts = _booked_counts(db, [r[0].id for r in rows])
    out = []
    for s, course, trainer, room, depot_id, depot in rows:
        booked = counts.get(s.id, 0)
        out.append(SessionOut(
            id=s.id, course_id=s.course_id, course_name=course, trainer_id=s.trainer_id, trainer_name=trainer,
            room_id=s.room_id, room_name=room, depot_id=depot_id, depot_name=depot, start=s.start, end=s.end,
            capacity=s.capacity, booked=booked, fill_rate=round(booked / s.capacity, 4) if s.capacity else 0.0,
            status=s.status, source=s.source))
    return out


def list_sessions(db: Session, params: PageParams, course_id: int | None = None, trainer_id: int | None = None,
                  room_id: int | None = None, start: datetime | None = None, end: datetime | None = None,
                  status: str | None = None, ids: list[int] | None = None) -> tuple[list[SessionOut], int]:
    stmt = _base_stmt()
    if ids is not None:
        stmt = stmt.where(TrainingSession.id.in_(ids))
    for col, value in ((TrainingSession.course_id, course_id), (TrainingSession.trainer_id, trainer_id),
                       (TrainingSession.room_id, room_id), (TrainingSession.status, status)):
        if value is not None:
            stmt = stmt.where(col == value)
    if start is not None:
        stmt = stmt.where(TrainingSession.start >= start)
    if end is not None:
        stmt = stmt.where(TrainingSession.start < end)
    rows, total = paginate(db, stmt, params, SORTABLE, [TrainingSession.start, TrainingSession.id])
    return _outs(db, rows), total


def get_session(db: Session, session_id: int) -> SessionOut:
    get_or_404(db, TrainingSession, session_id, "Session")
    return _outs(db, db.execute(_base_stmt().where(TrainingSession.id == session_id)).all())[0]


def session_detail(db: Session, session_id: int) -> SessionDetail:
    base = get_session(db, session_id)
    roster = [RosterRow(enrollment_id=e.id, driver_id=d.id, employee_code=d.employee_code, driver_name=d.name,
                        shift=d.shift, status=e.status)
              for e, d in db.execute(select(Enrollment, Driver).join(Driver, Driver.id == Enrollment.driver_id)
                                     .where(Enrollment.session_id == session_id).order_by(Driver.name))]
    return SessionDetail(**base.model_dump(), roster=roster)


def calendar_events(db: Session, start: datetime, end: datetime, course_id: int | None = None,
                    depot_id: int | None = None) -> list[SessionOut]:
    """Sessions that overlap [start, end), with their fill rate, for the calendar."""
    stmt = _base_stmt().where(TrainingSession.start < end, TrainingSession.end > start)
    if course_id is not None:
        stmt = stmt.where(TrainingSession.course_id == course_id)
    if depot_id is not None:
        stmt = stmt.where(Room.depot_id == depot_id)
    return _outs(db, db.execute(stmt.order_by(TrainingSession.start, TrainingSession.id)).all())


# ---- validation ---------------------------------------------------------------------------------

def _blocked(db: Session, owner, start: datetime) -> bool:
    """A trainer or room block (Phase 8 disruptions) that covers this start."""
    day = start.date()
    return any(b.time_of_day in (None, rules.time_of_day(start.hour)) for b in db.scalars(
        select(ResourceBlock).where(owner, ResourceBlock.start_date <= day, ResourceBlock.end_date >= day)))


def validate_session(db: Session, course: Course, trainer: Trainer, room: Room, start: datetime,
                     capacity: int, exclude_id: int | None = None) -> None:
    """Raise a 409 DomainError for the first new-session rule this session breaks."""
    if (start.weekday() not in rules.WORK_WEEKDAYS or start.hour not in rules.SLOT_HOURS
            or start.minute or start.second or start.microsecond):
        times = ", ".join(f"{h:02d}:00" for h in rules.SLOT_HOURS)
        raise conflict("off_grid_slot",
                       f"Sessions run Sunday to Thursday and start at {times}. {_fmt(start)} is not one of those slots.")
    now = sim_now(db)
    if start < now + timedelta(hours=rules.LEAD_TIME_HOURS):
        raise conflict("lead_time", f"A session must start at least {rules.LEAD_TIME_HOURS} hours from now "
                                    f"({_fmt(now)}).")
    if not trainer.is_active:
        raise conflict("trainer_inactive", f"{trainer.name} is not active.")
    qualified = db.scalar(select(exists().where(TrainerCourse.trainer_id == trainer.id,
                                                TrainerCourse.course_id == course.id)))
    if not qualified:
        raise conflict("trainer_not_qualified", f"{trainer.name} is not qualified to teach {course.name}.")
    if _blocked(db, ResourceBlock.trainer_id == trainer.id, start):
        raise conflict("trainer_away", f"{trainer.name} is away on {_fmt(start)}.")
    if _blocked(db, ResourceBlock.room_id == room.id, start):
        raise conflict("room_closed", f"{room.name} is closed on {_fmt(start)}.")

    end = start + timedelta(hours=course.duration_hours)
    others = select(TrainingSession).where(TrainingSession.status == "scheduled",
                                           TrainingSession.start < end, TrainingSession.end > start)
    if exclude_id is not None:
        others = others.where(TrainingSession.id != exclude_id)
    if clash := db.scalars(others.where(TrainingSession.trainer_id == trainer.id)).first():
        raise conflict("trainer_busy", f"{trainer.name} already teaches a session at {_fmt(clash.start)}.")

    # Weekly load uses the ISO week (Monday to Sunday), the same week the seed uses.
    week_start = datetime.combine(start.date() - timedelta(days=start.weekday()), datetime.min.time())
    week = select(func.count()).select_from(TrainingSession).where(
        TrainingSession.trainer_id == trainer.id, TrainingSession.status != "cancelled",
        TrainingSession.start >= week_start, TrainingSession.start < week_start + timedelta(days=7))
    if exclude_id is not None:
        week = week.where(TrainingSession.id != exclude_id)
    if (db.scalar(week) or 0) >= trainer.max_sessions_per_week:
        raise conflict("trainer_weekly_limit",
                       f"{trainer.name} already has {trainer.max_sessions_per_week} sessions that week.")

    if clash := db.scalars(others.where(TrainingSession.room_id == room.id)).first():
        raise conflict("room_busy", f"{room.name} is already booked at {_fmt(clash.start)}.")
    if capacity > room.capacity:
        raise conflict("room_too_small", f"{room.name} has {room.capacity} seats, fewer than {capacity}.")


# ---- writing ------------------------------------------------------------------------------------

def create_session(db: Session, data: SessionIn) -> SessionOut:
    course = get_or_404(db, Course, data.course_id, "Course")
    trainer = get_or_404(db, Trainer, data.trainer_id, "Trainer")
    room = get_or_404(db, Room, data.room_id, "Room")
    capacity = data.capacity or min(course.default_capacity, room.capacity)
    start = data.start.replace(tzinfo=None)
    validate_session(db, course, trainer, room, start, capacity)
    s = TrainingSession(course_id=course.id, trainer_id=trainer.id, room_id=room.id, start=start,
                        end=start + timedelta(hours=course.duration_hours), capacity=capacity,
                        status="scheduled", source="manual")
    db.add(s)
    db.flush()
    audit.record(db, "session_created", "session", s.id, course=course.name, trainer=trainer.name,
                 room=room.name, start=start, capacity=capacity)
    enqueue(db, s.id, "create")
    db.commit()
    return get_session(db, s.id)


def _editable(db: Session, s: TrainingSession) -> None:
    if s.status != "scheduled" or s.start <= sim_now(db):
        raise conflict("session_locked", "Only scheduled sessions that have not started yet can be changed.")


def update_session(db: Session, session_id: int, data: SessionPatch) -> SessionOut:
    s = get_or_404(db, TrainingSession, session_id, "Session")
    _editable(db, s)
    fields = data.model_dump(exclude_unset=True, exclude_none=True)
    if "start" in fields:
        fields["start"] = fields["start"].replace(tzinfo=None)
    course = get_or_404(db, Course, fields.get("course_id", s.course_id), "Course")
    trainer = get_or_404(db, Trainer, fields.get("trainer_id", s.trainer_id), "Trainer")
    room = get_or_404(db, Room, fields.get("room_id", s.room_id), "Room")
    start = fields.get("start", s.start)
    capacity = fields.get("capacity", s.capacity)

    moved = any(k in fields and fields[k] != getattr(s, k) for k in ("course_id", "trainer_id", "room_id", "start"))
    if moved:
        validate_session(db, course, trainer, room, start, capacity, exclude_id=s.id)
    elif capacity > room.capacity:
        raise conflict("room_too_small", f"{room.name} has {room.capacity} seats, fewer than {capacity}.")
    booked = _booked_counts(db, [s.id]).get(s.id, 0)
    if capacity < booked:
        raise conflict("capacity_below_bookings", f"{booked} drivers are already booked. Cancel some first.")

    fields["end"] = start + timedelta(hours=course.duration_hours)
    changed = audit.changes(s, fields)
    if changed:
        audit.record(db, "session_updated", "session", s.id, changes=changed)
        enqueue(db, s.id, "update")
        db.commit()
    return get_session(db, s.id)


def cancel_session(db: Session, session_id: int) -> SessionOut:
    s = get_or_404(db, TrainingSession, session_id, "Session")
    _editable(db, s)
    s.status = "cancelled"
    cancelled = 0
    for e in db.scalars(select(Enrollment).where(Enrollment.session_id == s.id, Enrollment.status == "booked")):
        e.status = "cancelled"
        cancelled += 1
    audit.record(db, "session_cancelled", "session", s.id, cancelled_bookings=cancelled)
    enqueue_if_synced(db, s.id, "delete")
    db.commit()
    return get_session(db, s.id)

