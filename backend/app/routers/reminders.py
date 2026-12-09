"""Reminder trial: the measured summary and the list of reminders (Phase 10). Read only."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.reminders import ReminderPage, ReminderSummary
from app.services import reminders as svc

router = APIRouter(prefix="/reminders", tags=["reminders"])


@router.get("/summary", response_model=ReminderSummary)
def reminder_summary(db: Session = Depends(get_db)):
    return svc.summary(db)


@router.get("", response_model=ReminderPage)
def list_reminders(
    limit: int = Query(25, ge=1, le=200),
    offset: int = Query(0, ge=0),
    group: Literal["treatment", "control"] | None = None,
    outcome: Literal["attended", "no_show", "upcoming", "cancelled"] | None = None,
    db: Session = Depends(get_db),
):
    return svc.list_reminders(db, limit, offset, group, outcome)
