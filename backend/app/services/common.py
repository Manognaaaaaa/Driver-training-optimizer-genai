"""Small lookups shared by the ERP services."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from app.models import Depot, Enrollment, SimState, TrainingSession
from app.services.errors import conflict, not_found


def sim_now(db: Session) -> datetime:
    """Simulated now (CLAUDE.md rule 6). Before the first seed, the start of the sim year."""
    state = db.get(SimState, 1)
    if state is not None:
        return state.now
    from app.simulator.rules import SIM_YEAR
    return datetime(SIM_YEAR, 1, 1)


def get_or_404(db: Session, model, obj_id: int, label: str):
    obj = db.get(model, obj_id)
    if obj is None:
        raise not_found(label)
    return obj


def require_depot(db: Session, depot_id: int) -> Depot:
    return get_or_404(db, Depot, depot_id, "Depot")


def future_bookings_stmt(now: datetime):
    """Booked enrollments in scheduled sessions that start at or after `now`."""
    return (select(Enrollment.id).join(TrainingSession, TrainingSession.id == Enrollment.session_id)
            .where(Enrollment.status == "booked", TrainingSession.status == "scheduled",
                   TrainingSession.start >= now))


def ensure_unique(db: Session, column, value, exclude_id: int | None, code: str, label: str) -> None:
    model = column.class_
    stmt = select(exists().where(column == value, *( [model.id != exclude_id] if exclude_id else [])))
    if db.scalar(stmt):
        raise conflict(code, f"{label} '{value}' is already in use.")
