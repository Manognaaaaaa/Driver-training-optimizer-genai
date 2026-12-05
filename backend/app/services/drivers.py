"""Drivers and their absences."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from sqlalchemy import exists, or_, select
from sqlalchemy.orm import Session

from app.models import Course, Depot, Driver, DriverAbsence, Enrollment, TrainingSession
from app.schemas.master import (
    AbsenceIn,
    AbsenceOut,
    BookingOut,
    DriverDetail,
    DriverIn,
    DriverOut,
    DriverPatch,
)
from app.services import audit
from app.services.common import ensure_unique, future_bookings_stmt, get_or_404, require_depot, sim_now
from app.services.errors import DomainError, conflict
from app.services.pagination import PageParams, paginate
from app.simulator.engine import GENERATED_DIR

SORTABLE = {"employee_code": Driver.employee_code, "name": Driver.name, "shift": Driver.shift,
            "depot": Depot.name, "hire_date": Driver.hire_date, "is_active": Driver.is_active}


def _out(d: Driver, depot_name: str) -> DriverOut:
    return DriverOut(id=d.id, employee_code=d.employee_code, name=d.name, nationality=d.nationality,
                     shift=d.shift, depot_id=d.depot_id, depot_name=depot_name, hire_date=d.hire_date,
                     is_active=d.is_active)


def list_drivers(db: Session, params: PageParams, search: str | None = None, depot_id: int | None = None,
                 shift: str | None = None, active: bool | None = None) -> tuple[list[DriverOut], int]:
    stmt = select(Driver, Depot.name).join(Depot, Depot.id == Driver.depot_id)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(or_(Driver.name.ilike(like), Driver.employee_code.ilike(like)))
    if depot_id is not None:
        stmt = stmt.where(Driver.depot_id == depot_id)
    if shift:
        stmt = stmt.where(Driver.shift == shift)
    if active is not None:
        stmt = stmt.where(Driver.is_active.is_(active))
    rows, total = paginate(db, stmt, params, SORTABLE, [Driver.employee_code])
    return [_out(d, depot) for d, depot in rows], total


def get_driver(db: Session, driver_id: int) -> DriverOut:
    d = get_or_404(db, Driver, driver_id, "Driver")
    return _out(d, db.get(Depot, d.depot_id).name)


def driver_detail(db: Session, driver_id: int) -> DriverDetail:
    d = get_or_404(db, Driver, driver_id, "Driver")
    depot = db.get(Depot, d.depot_id).name
    now = sim_now(db)
    rows = db.execute(
        select(Enrollment, TrainingSession, Course.name)
        .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
        .join(Course, Course.id == TrainingSession.course_id)
        .where(Enrollment.driver_id == d.id).order_by(TrainingSession.start)
    ).all()
    upcoming, completed = [], []
    for e, s, course in rows:
        b = BookingOut(enrollment_id=e.id, session_id=s.id, course_name=course, start=s.start, status=e.status)
        if e.status == "attended":
            completed.append(b)
        elif e.status == "booked" and s.status == "scheduled" and s.start >= now:
            upcoming.append(b)
    absences = [AbsenceOut(id=a.id, start_date=a.start_date, end_date=a.end_date, reason=a.reason)
                for a in db.scalars(select(DriverAbsence).where(DriverAbsence.driver_id == d.id)
                                    .order_by(DriverAbsence.start_date.desc()))]
    years = max(0, (now.date() - d.hire_date).days // 365)
    return DriverDetail(**_out(d, depot).model_dump(), note=matching_note(d.shift, depot, years),
                        upcoming=upcoming, completed=completed, absences=absences)


def create_driver(db: Session, data: DriverIn) -> DriverOut:
    require_depot(db, data.depot_id)
    ensure_unique(db, Driver.employee_code, data.employee_code, None, "duplicate_code", "Employee code")
    d = Driver(**data.model_dump())
    db.add(d)
    db.flush()
    audit.record(db, "driver_created", "driver", d.id, employee_code=d.employee_code)
    db.commit()
    return get_driver(db, d.id)


def update_driver(db: Session, driver_id: int, data: DriverPatch) -> DriverOut:
    d = get_or_404(db, Driver, driver_id, "Driver")
    fields = data.model_dump(exclude_unset=True)
    if "depot_id" in fields:
        require_depot(db, fields["depot_id"])
    if "employee_code" in fields:
        ensure_unique(db, Driver.employee_code, fields["employee_code"], d.id, "duplicate_code", "Employee code")
    changed = audit.changes(d, fields)
    if changed:
        audit.record(db, "driver_updated", "driver", d.id, changes=changed)
        db.commit()
    return get_driver(db, d.id)


def delete_driver(db: Session, driver_id: int) -> None:
    d = get_or_404(db, Driver, driver_id, "Driver")
    if db.scalar(select(exists(future_bookings_stmt(sim_now(db)).where(Enrollment.driver_id == d.id)))):
        raise conflict("has_future_bookings",
                       f"{d.name} has upcoming bookings. Cancel them or deactivate the driver instead.")
    has_history = db.scalar(select(exists().where(Enrollment.driver_id == d.id))) or \
        db.scalar(select(exists().where(DriverAbsence.driver_id == d.id)))
    if has_history:
        raise conflict("has_history", f"{d.name} has training history. Deactivate the driver instead.")
    audit.record(db, "driver_deleted", "driver", d.id, employee_code=d.employee_code)
    db.delete(d)
    db.commit()


# ---- absences ---------------------------------------------------------------------------------

def list_absences(db: Session, driver_id: int) -> list[AbsenceOut]:
    get_or_404(db, Driver, driver_id, "Driver")
    return driver_detail(db, driver_id).absences


def add_absence(db: Session, driver_id: int, data: AbsenceIn) -> AbsenceOut:
    get_or_404(db, Driver, driver_id, "Driver")
    if data.end_date < data.start_date:
        raise DomainError(422, "bad_dates", "The end date is before the start date.")
    a = DriverAbsence(driver_id=driver_id, **data.model_dump())
    db.add(a)
    db.flush()
    audit.record(db, "absence_created", "driver", driver_id, absence_id=a.id,
                 start_date=a.start_date, end_date=a.end_date)
    db.commit()
    return AbsenceOut(id=a.id, start_date=a.start_date, end_date=a.end_date, reason=a.reason)


def delete_absence(db: Session, driver_id: int, absence_id: int) -> None:
    a = db.get(DriverAbsence, absence_id)
    if a is None or a.driver_id != driver_id:
        raise DomainError(404, "not_found", "Absence not found.")
    audit.record(db, "absence_deleted", "driver", driver_id, absence_id=a.id)
    db.delete(a)
    db.commit()


# ---- generated notes --------------------------------------------------------------------------

@lru_cache
def _notes(path: Path) -> tuple[dict, ...]:
    if not path.is_file():
        return ()
    return tuple(json.loads(path.read_text(encoding="utf-8")).get("items", []))


def matching_note(shift: str, depot: str, years: int) -> str | None:
    """The generated note whose profile has the same shift and depot and the closest years of service."""
    options = [n for n in _notes(GENERATED_DIR / "driver_notes.json") if n["shift"] == shift and n["depot"] == depot]
    if not options:
        return None
    return min(options, key=lambda n: abs(n["years_of_service"] - years))["note"]
