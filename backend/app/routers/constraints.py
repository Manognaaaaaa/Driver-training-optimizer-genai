"""Dry-run plan check. Writes nothing: no schedule change and no audit row."""

from typing import Any

from fastapi import APIRouter, Body, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.plan import CheckResult
from app.services.common import sim_now
from app.services.constraints import check_plan

router = APIRouter(prefix="/constraints", tags=["constraints"])


@router.post("/check", response_model=CheckResult)
def check(plan: Any = Body(...), db: Session = Depends(get_db)):
    """Check a plan against every rule at sim now. Schema problems come back as violations too, so the
    answer always has the same shape."""
    return check_plan(db, plan, sim_now(db))
