from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers._common import page_params
from app.schemas.master import TrainerDetail, TrainerIn, TrainerOut, TrainerPatch
from app.services import trainers as svc
from app.services.pagination import Page, PageParams

router = APIRouter(prefix="/trainers", tags=["trainers"])


@router.get("", response_model=Page[TrainerOut])
def list_trainers(params: PageParams = Depends(page_params), search: str | None = None,
                  course_id: int | None = None, active: bool | None = None, db: Session = Depends(get_db)):
    items, total = svc.list_trainers(db, params, search, course_id, active)
    return Page[TrainerOut](items=items, total=total, limit=params.limit, offset=params.offset)


@router.post("", response_model=TrainerOut, status_code=201)
def create_trainer(body: TrainerIn, db: Session = Depends(get_db)):
    return svc.create_trainer(db, body)


@router.get("/{trainer_id}", response_model=TrainerDetail)
def get_trainer(trainer_id: int, db: Session = Depends(get_db)):
    return svc.trainer_detail(db, trainer_id)


@router.patch("/{trainer_id}", response_model=TrainerOut)
def update_trainer(trainer_id: int, body: TrainerPatch, db: Session = Depends(get_db)):
    return svc.update_trainer(db, trainer_id, body)


@router.delete("/{trainer_id}", status_code=204)
def delete_trainer(trainer_id: int, db: Session = Depends(get_db)):
    svc.delete_trainer(db, trainer_id)
    return Response(status_code=204)
