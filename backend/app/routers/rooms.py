from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.routers._common import page_params
from app.schemas.master import RoomIn, RoomOut, RoomPatch
from app.services import rooms_courses as svc
from app.services.pagination import Page, PageParams

router = APIRouter(prefix="/rooms", tags=["rooms"])


@router.get("", response_model=Page[RoomOut])
def list_rooms(params: PageParams = Depends(page_params), search: str | None = None,
               depot_id: int | None = None, db: Session = Depends(get_db)):
    items, total = svc.list_rooms(db, params, search, depot_id)
    return Page[RoomOut](items=items, total=total, limit=params.limit, offset=params.offset)


@router.post("", response_model=RoomOut, status_code=201)
def create_room(body: RoomIn, db: Session = Depends(get_db)):
    return svc.create_room(db, body)


@router.get("/{room_id}", response_model=RoomOut)
def get_room(room_id: int, db: Session = Depends(get_db)):
    return svc.get_room(db, room_id)


@router.patch("/{room_id}", response_model=RoomOut)
def update_room(room_id: int, body: RoomPatch, db: Session = Depends(get_db)):
    return svc.update_room(db, room_id, body)


@router.delete("/{room_id}", status_code=204)
def delete_room(room_id: int, db: Session = Depends(get_db)):
    svc.delete_room(db, room_id)
    return Response(status_code=204)
