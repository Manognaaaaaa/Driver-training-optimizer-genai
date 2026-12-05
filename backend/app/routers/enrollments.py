from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers._common import page_params
from app.schemas.scheduling import EnrollmentIn, EnrollmentOut, EnrollmentPatch
from app.services import enrollments as svc
from app.services.pagination import Page, PageParams

router = APIRouter(prefix="/enrollments", tags=["enrollments"])


@router.get("", response_model=Page[EnrollmentOut])
def list_enrollments(params: PageParams = Depends(page_params), session_id: int | None = None,
                     driver_id: int | None = None,
                     status: Literal["booked", "attended", "no_show", "cancelled"] | None = None,
                     db: Session = Depends(get_db)):
    items, total = svc.list_enrollments(db, params, session_id, driver_id, status)
    return Page[EnrollmentOut](items=items, total=total, limit=params.limit, offset=params.offset)


@router.post("", response_model=EnrollmentOut, status_code=201)
def book(body: EnrollmentIn, db: Session = Depends(get_db)):
    return svc.book(db, body)


@router.patch("/{enrollment_id}", response_model=EnrollmentOut)
def update(enrollment_id: int, body: EnrollmentPatch, db: Session = Depends(get_db)):
    return svc.cancel(db, enrollment_id)
