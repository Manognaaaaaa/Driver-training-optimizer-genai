from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.master import DepotOut
from app.services import rooms_courses as svc

router = APIRouter(prefix="/depots", tags=["depots"])


@router.get("", response_model=list[DepotOut])
def list_depots(db: Session = Depends(get_db)):
    return svc.list_depots(db)
