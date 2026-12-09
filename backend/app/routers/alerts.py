"""Alerts opened by the weekly forecast, and the trainer's decisions on their ranked plans (Phase 9)."""

from collections.abc import Callable
from typing import Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.planning import ALERT_STATUSES, RISK_LEVELS
from app.routers._common import page_params
from app.routers.planner import get_session_factory
from app.schemas.tracking import AlertOut
from app.services import decisions
from app.services import planner_runs
from app.services import tracking_views as views
from app.services.calendar_sync import sync_in_background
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


@router.get("/{alert_id}/plans")
def alert_plans(alert_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    """The message and the up to 3 ranked plans of the alert's latest ranked run."""
    return planner_runs.alert_plans_view(db, alert_id)


class Reason(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reason: str = Field(min_length=1, max_length=300)


@router.post("/{alert_id}/plans/{plan_id}/approve")
def approve_plan(alert_id: int, plan_id: int, background: BackgroundTasks, db: Session = Depends(get_db),
                 factory: Callable[[], Session] = Depends(get_session_factory)) -> dict[str, Any]:
    out = decisions.approve(db, alert_id, plan_id)
    background.add_task(sync_in_background, factory)     # after the approval has committed
    return out


@router.post("/{alert_id}/plans/{plan_id}/reject")
def reject_plan(alert_id: int, plan_id: int, body: Reason, db: Session = Depends(get_db)) -> dict[str, Any]:
    return decisions.reject(db, alert_id, plan_id, body.reason)


@router.post("/{alert_id}/reject_all")
def reject_all(alert_id: int, body: Reason, db: Session = Depends(get_db)) -> dict[str, Any]:
    return decisions.reject_all(db, alert_id, body.reason)
