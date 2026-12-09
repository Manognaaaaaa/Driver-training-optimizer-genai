"""Manual bookings. Basic checks only; the full booking rules (shift, 12-hour gap) are the Phase 5
constraint checker's job."""

from __future__ import annotations

from datetime import date

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.models import Course, Driver, DriverAbsence, Enrollment, TrainingSession
from app.schemas.scheduling import EnrollmentIn, EnrollmentOut
from app.services import audit
from app.services.calendar_outbox import enqueue_if_synced
from app.services.common import get_or_404, sim_now
from app.services.errors import conflict
from app.services.pagination import PageParams, paginate
from app.services.sessions import COUNTED

SORTABLE = {"start": TrainingSession.start, "driver": Driver.name, "status": Enrollment.status}


def _stmt():
    return (select(Enrollment, Driver, TrainingSession, Course.name)
            .join(Driver, Driver.id == Enrollment.driver_id)
            .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
            .join(Course, Course.id == TrainingSession.course_id))


def _out(e: Enrollment, d: Driver, s: TrainingSession, course: str) -> EnrollmentOut:
    return EnrollmentOut(id=e.id, driver_id=d.id, employee_code=d.employee_code, driver_name=d.name,
                         session_id=s.id, course_name=course, start=s.start, status=e.status)


def list_enrollments(db: Session, params: PageParams, session_id: int | None = None, driver_id: int | None = None,
                     status: str | None = None) -> tuple[list[EnrollmentOut], int]:
    stmt = _stmt()
    if session_id is not None:
        stmt = stmt.where(Enrollment.session_id == session_id)
    if driver_id is not None:
        stmt = stmt.where(Enrollment.driver_id == driver_id)
    if status:
        stmt = stmt.where(Enrollment.status == status)
    rows, total = paginate(db, stmt, params, SORTABLE, [TrainingSession.start, Enrollment.id])
    return [_out(*r) for r in rows], total


def get_enrollment(db: Session, enrollment_id: int) -> EnrollmentOut:
    get_or_404(db, Enrollment, enrollment_id, "Booking")
    return _out(*db.execute(_stmt().where(Enrollment.id == enrollment_id)).one())


def book(db: Session, data: EnrollmentIn) -> EnrollmentOut:
    driver = get_or_404(db, Driver, data.driver_id, "Driver")
    s = get_or_404(db, TrainingSession, data.session_id, "Session")
    course = db.get(Course, s.course_id)
    day: date = s.start.date()

    if s.status != "scheduled" or s.start <= sim_now(db):
        raise conflict("session_not_bookable", "Only scheduled sessions that have not started can be booked.")
    if not driver.is_active:
        raise conflict("driver_inactive", f"{driver.name} is not active.")
    taken = db.scalar(select(exists().where(Enrollment.session_id == s.id, Enrollment.driver_id == driver.id,
                                            Enrollment.status.in_(COUNTED))))
    if taken:
        raise conflict("already_booked", f"{driver.name} is already booked on this session.")
    seats = db.scalars(select(Enrollment.id).where(Enrollment.session_id == s.id,
                                                   Enrollment.status.in_(COUNTED))).all()
    if len(seats) >= s.capacity:
        raise conflict("session_full", f"This session is full ({s.capacity} seats).")

    same_course = (select(Enrollment.status).join(TrainingSession, TrainingSession.id == Enrollment.session_id)
                   .where(Enrollment.driver_id == driver.id, TrainingSession.course_id == s.course_id,
                          TrainingSession.start >= s.start.replace(month=1, day=1, hour=0)))
    statuses = set(db.scalars(same_course))
    if "attended" in statuses:
        raise conflict("already_completed", f"{driver.name} has already completed {course.name} this year.")
    if "booked" in statuses:
        raise conflict("already_booked", f"{driver.name} is already booked on another {course.name} session.")
    absent = db.scalar(select(exists().where(DriverAbsence.driver_id == driver.id,
                                             DriverAbsence.start_date <= day, DriverAbsence.end_date >= day)))
    if absent:
        raise conflict("driver_absent", f"{driver.name} is absent on {day:%a} {day.day} {day:%b}.")
    busy = db.scalar(select(exists().where(
        Enrollment.driver_id == driver.id, Enrollment.status == "booked",
        Enrollment.session_id == TrainingSession.id, TrainingSession.status == "scheduled",
        TrainingSession.start >= s.start.replace(hour=0), TrainingSession.start < s.start.replace(hour=23, minute=59))))
    if busy:
        raise conflict("driver_busy_that_day", f"{driver.name} already has a session that day.")

    e = db.scalar(select(Enrollment).where(Enrollment.session_id == s.id, Enrollment.driver_id == driver.id))
    if e is None:
        e = Enrollment(driver_id=driver.id, session_id=s.id, status="booked")
        db.add(e)
    else:  # re-book a cancelled booking (one row per driver and session)
        e.status = "booked"
    db.flush()
    audit.record(db, "enrollment_created", "enrollment", e.id, session_id=s.id, employee_code=driver.employee_code)
    enqueue_if_synced(db, s.id, "update")         # the booked count in the event description changes
    db.commit()
    return get_enrollment(db, e.id)


def cancel(db: Session, enrollment_id: int) -> EnrollmentOut:
    e = get_or_404(db, Enrollment, enrollment_id, "Booking")
    s = db.get(TrainingSession, e.session_id)
    if e.status != "booked" or s.status != "scheduled" or s.start <= sim_now(db):
        raise conflict("booking_locked", "Only upcoming bookings can be cancelled.")
    e.status = "cancelled"
    audit.record(db, "enrollment_cancelled", "enrollment", e.id, session_id=s.id)
    enqueue_if_synced(db, s.id, "update")
    db.commit()
    return get_enrollment(db, e.id)
