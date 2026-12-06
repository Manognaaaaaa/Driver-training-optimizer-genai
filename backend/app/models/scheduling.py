"""Scheduling: sessions, enrollments, driver absences, trainer and room blocks, and the simulated clock."""

from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models._common import one_of, wall_clock_now

SESSION_STATUSES = ("scheduled", "completed", "cancelled")
SESSION_SOURCES = ("seed", "plan", "manual")
ENROLLMENT_STATUSES = ("booked", "attended", "no_show", "cancelled")
BLOCK_KINDS = ("trainer", "room")
BLOCK_TIMES = ("morning", "afternoon", "evening")   # None means the whole day


class TrainingSession(Base):
    """One scheduled training session. Table name is `sessions`; the class name avoids
    a clash with SQLAlchemy's `Session`."""

    __tablename__ = "sessions"
    __table_args__ = (
        one_of("status", SESSION_STATUSES, "ck_sessions_status"),
        one_of("source", SESSION_SOURCES, "ck_sessions_source"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    trainer_id: Mapped[int] = mapped_column(ForeignKey("trainers.id"), index=True)
    room_id: Mapped[int] = mapped_column(ForeignKey("rooms.id"), index=True)
    start: Mapped[datetime] = mapped_column(DateTime, index=True)
    end: Mapped[datetime] = mapped_column(DateTime)
    capacity: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20), default="scheduled")
    source: Mapped[str] = mapped_column(String(20), default="seed")
    google_event_id: Mapped[str | None] = mapped_column(String(255), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)


class Enrollment(Base):
    __tablename__ = "enrollments"
    __table_args__ = (
        UniqueConstraint("driver_id", "session_id", name="uq_enrollments_driver_session"),
        one_of("status", ENROLLMENT_STATUSES, "ck_enrollments_status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    driver_id: Mapped[int] = mapped_column(ForeignKey("drivers.id"), index=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("sessions.id"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="booked")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now, onupdate=wall_clock_now)


class DriverAbsence(Base):
    __tablename__ = "driver_absences"

    id: Mapped[int] = mapped_column(primary_key=True)
    driver_id: Mapped[int] = mapped_column(ForeignKey("drivers.id"), index=True)
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    reason: Mapped[str] = mapped_column(String(255))


class ResourceBlock(Base):
    """A trainer who is away, or a room that is closed, on a date range (Phase 8 disruptions).
    New sessions cannot use a blocked trainer or room. time_of_day None blocks the whole day."""

    __tablename__ = "resource_blocks"
    __table_args__ = (
        one_of("kind", BLOCK_KINDS, "ck_resource_blocks_kind"),
        CheckConstraint("time_of_day IS NULL OR time_of_day IN ('morning', 'afternoon', 'evening')",
                        name="ck_resource_blocks_time_of_day"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))
    trainer_id: Mapped[int | None] = mapped_column(ForeignKey("trainers.id"), index=True, default=None)
    room_id: Mapped[int | None] = mapped_column(ForeignKey("rooms.id"), index=True, default=None)
    start_date: Mapped[date] = mapped_column(Date)
    end_date: Mapped[date] = mapped_column(Date)
    time_of_day: Mapped[str | None] = mapped_column(String(10), default=None)
    disruption_id: Mapped[int | None] = mapped_column(ForeignKey("disruption_events.id"), index=True, default=None)
    reason: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)


class SimState(Base):
    """Single-row table holding the simulated clock. `now` is the app's notion of now."""

    __tablename__ = "sim_state"
    __table_args__ = (CheckConstraint("id = 1", name="ck_sim_state_single_row"),)

    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    now: Mapped[datetime] = mapped_column(DateTime)
    started_at: Mapped[datetime] = mapped_column(DateTime)
    seed: Mapped[int] = mapped_column(Integer)
