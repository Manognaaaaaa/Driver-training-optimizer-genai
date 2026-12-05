"""Alerts opened by the weekly forecast. Planning actions come in Phase 7."""

from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.planning import ALERT_STATUSES, RISK_LEVELS
from app.routers._common import page_params
from app.schemas.tracking import AlertOut
from app.services import tracking_views as views
from app.services.pagination import Page, PageParams

router = APIRouter(prefix="/alerts", tags=["alerts"])

AlertStatus = Literal[ALERT_STATUSES]  # type: ignore[valid-type]
RiskLevel = Literal[RISK_LEVELS]  # type: ignore[valid-type]


@router.get("", response_model=Page[AlertOut])
def list_alerts(params: PageParams = Depends(page_params), status: AlertStatus | None = None,
                risk_level: RiskLevel | None = None, course_id: int | None = None, active: bool | None = None,
                db: Session = Depends(get_db)):
    items, total = views.list_alerts(db, params, status, risk_level, course_id, active)
    return Page[AlertOut](items=items, total=total, limit=params.limit, offset=params.offset)


@router.get("/{alert_id}", response_model=AlertOut)
def get_alert(alert_id: int, db: Session = Depends(get_db)):
    return views.alert_detail(db, alert_id)
