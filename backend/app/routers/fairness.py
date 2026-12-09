"""Fairness of plan changes (Phase 12): GET /api/fairness/summary."""

from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import fairness

router = APIRouter(prefix="/fairness", tags=["fairness"])


@router.get("/summary")
def summary(scope: Literal["approved", "proposed"] = "approved",
            start: date | None = Query(None, alias="from"), end: date | None = Query(None, alias="to"),
            db: Session = Depends(get_db)) -> dict[str, Any]:
    """Burden share against eligible-pool share per shift, depot and nationality, with a flag above 1.25."""
    return fairness.evaluate(db, scope, start, end)
