"""Responsible AI metrics (Phase 12): GET /api/responsible-ai/metrics."""

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import responsible_ai

router = APIRouter(prefix="/responsible-ai", tags=["responsible-ai"])


@router.get("/metrics")
def metrics(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Every quality, hallucination, privacy and reliability metric with its target and a traffic-light status."""
    return responsible_ai.metrics(db)
