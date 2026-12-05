from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers._common import page_params
from app.schemas.scheduling import SessionDetail, SessionIn, SessionOut, SessionPatch
from app.services import sessions as svc
from app.services.pagination import Page, PageParams

router = APIRouter(prefix="/sessions", tags=["sessions"])


@router.get("", response_model=Page[SessionOut])
def list_sessions(params: PageParams = Depends(page_params), course_id: int | None = None,
                  trainer_id: int | None = None, room_id: int | None = None, start: datetime | None = None,
                  end: datetime | None = None, status: Literal["scheduled", "completed", "cancelled"] | None = None,
                  db: Session = Depends(get_db)):
    items, total = svc.list_sessions(db, params, course_id, trainer_id, room_id, start, end, status)
    return Page[SessionOut](items=items, total=total, limit=params.limit, offset=params.offset)


@router.post("", response_model=SessionOut, status_code=201)
def create_session(body: SessionIn, db: Session = Depends(get_db)):
    return svc.create_session(db, body)


@router.get("/{session_id}", response_model=SessionDetail)
def get_session(session_id: int, db: Session = Depends(get_db)):
    return svc.session_detail(db, session_id)


@router.patch("/{session_id}", response_model=SessionOut)
def update_session(session_id: int, body: SessionPatch, db: Session = Depends(get_db)):
    return svc.update_session(db, session_id, body)


@router.delete("/{session_id}", response_model=SessionOut)
def cancel_session(session_id: int, db: Session = Depends(get_db)):
    """Cancels the session and its bookings. Sessions are never hard-deleted."""
    return svc.cancel_session(db, session_id)
