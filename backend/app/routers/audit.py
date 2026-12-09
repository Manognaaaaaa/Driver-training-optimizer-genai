"""Audit log (Phase 12): filtered list, CSV export and the value lists for the filters."""

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.services import audit_views as svc

router = APIRouter(prefix="/audit", tags=["audit"])


def _filters(actor: str | None = None, action: str | None = None, entity_type: str | None = None,
             entity_id: int | None = None, start: date | None = Query(None, alias="from"),
             end: date | None = Query(None, alias="to")) -> dict[str, Any]:
    return {"actor": actor, "action": action, "entity_type": entity_type, "entity_id": entity_id,
            "start": start, "end": end}


@router.get("")
def list_audit(limit: int = Query(50, ge=1, le=500), offset: int = Query(0, ge=0),
               filters: dict[str, Any] = Depends(_filters), db: Session = Depends(get_db)) -> dict[str, Any]:
    """Newest first. Dates filter on the simulated time of the entry."""
    return svc.list_audit(db, limit, offset, **filters)


@router.get("/facets")
def facets(db: Session = Depends(get_db)) -> dict[str, list[str]]:
    return svc.facets(db)


@router.get("/export.csv")
def export_csv(filters: dict[str, Any] = Depends(_filters), db: Session = Depends(get_db)) -> Response:
    return Response(svc.audit_csv(db, **filters), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="audit_log.csv"'})
