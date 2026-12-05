from datetime import datetime

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.scheduling import SessionOut
from app.services import sessions as svc
from app.services.errors import DomainError

router = APIRouter(prefix="/calendar", tags=["calendar"])

MAX_RANGE_DAYS = 62


@router.get("", response_model=list[SessionOut])
def calendar(start: datetime, end: datetime, course_id: int | None = None, depot_id: int | None = None,
             db: Session = Depends(get_db)):
    """Sessions overlapping [start, end) with fill rate = booked / capacity."""
    start, end = start.replace(tzinfo=None), end.replace(tzinfo=None)
    if end <= start or (end - start).days > MAX_RANGE_DAYS:
        raise DomainError(422, "bad_range", f"Give an end after the start, at most {MAX_RANGE_DAYS} days apart.")
    return svc.calendar_events(db, start, end, course_id, depot_id)
