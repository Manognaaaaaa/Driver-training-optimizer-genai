from typing import Literal

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers._common import page_params
from app.schemas.master import AbsenceIn, AbsenceOut, DriverDetail, DriverIn, DriverOut, DriverPatch
from app.services import drivers as svc
from app.services.pagination import Page, PageParams

router = APIRouter(prefix="/drivers", tags=["drivers"])


@router.get("", response_model=Page[DriverOut])
def list_drivers(
    params: PageParams = Depends(page_params),
    search: str | None = None,
    depot_id: int | None = None,
    shift: Literal["day", "night", "rotating"] | None = None,
    active: bool | None = Query(None),
    db: Session = Depends(get_db),
):
    items, total = svc.list_drivers(db, params, search, depot_id, shift, active)
    return Page[DriverOut](items=items, total=total, limit=params.limit, offset=params.offset)


@router.post("", response_model=DriverOut, status_code=201)
def create_driver(body: DriverIn, db: Session = Depends(get_db)):
    return svc.create_driver(db, body)


@router.get("/{driver_id}", response_model=DriverDetail)
def get_driver(driver_id: int, db: Session = Depends(get_db)):
    return svc.driver_detail(db, driver_id)


@router.patch("/{driver_id}", response_model=DriverOut)
def update_driver(driver_id: int, body: DriverPatch, db: Session = Depends(get_db)):
    return svc.update_driver(db, driver_id, body)


@router.delete("/{driver_id}", status_code=204)
def delete_driver(driver_id: int, db: Session = Depends(get_db)):
    svc.delete_driver(db, driver_id)
    return Response(status_code=204)


@router.get("/{driver_id}/absences", response_model=list[AbsenceOut])
def list_absences(driver_id: int, db: Session = Depends(get_db)):
    return svc.list_absences(db, driver_id)


@router.post("/{driver_id}/absences", response_model=AbsenceOut, status_code=201)
def add_absence(driver_id: int, body: AbsenceIn, db: Session = Depends(get_db)):
    return svc.add_absence(db, driver_id, body)


@router.delete("/{driver_id}/absences/{absence_id}", status_code=204)
def delete_absence(driver_id: int, absence_id: int, db: Session = Depends(get_db)):
    svc.delete_absence(db, driver_id, absence_id)
    return Response(status_code=204)
