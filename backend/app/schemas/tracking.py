"""Tracking, forecast and alert responses. Percentages are 0 to 1 floats (CLAUDE.md section 9)."""

from datetime import date, datetime
from typing import Any

from pydantic import BaseModel

from app.schemas.scheduling import SessionOut


class Reason(BaseModel):
    model_config = {"extra": "allow"}
    code: str


class SeriesPoint(BaseModel):
    week_end: date
    actual: int | None
    pace: float


class CourseRow(BaseModel):
    course_id: int
    code: str
    name: str
    target: int
    attended: int
    completion: float
    pace: float
    gap: int
    projected: float
    low: float
    high: float
    p_hit: float
    risk_level: str
    shortfall_type: str | None
    show_up: float
    fill: float
    fleet_show_up: float
    completed_sessions: int
    future_sessions: int
    booked_future: int
    free_future: int
    pool_size: int
    pool_left: int
    reasons: list[Reason]
    alert_id: int | None
    alert_status: str | None


class Summary(BaseModel):
    now: datetime
    target: int
    attended: int
    completion: float
    expected: float
    courses: int
    at_risk: int
    by_risk: dict[str, int]
    open_alerts: int
    series: list[SeriesPoint]


class SnapshotOut(BaseModel):
    sim_date: date
    attended: int
    projected: float
    low: float
    high: float
    p_hit: float
    risk_level: str


class AlertOut(BaseModel):
    id: int
    course_id: int
    course_code: str
    course_name: str
    status: str
    risk_level: str
    shortfall_type: str
    stale: bool
    details: dict[str, Any]
    opened_at: datetime
    updated_at: datetime
    resolved_at: datetime | None
    age_days: int = 0                 # days since opened, at sim now
    has_message: bool = False         # the explainer has written a message (Phase 9)


class CourseDetail(CourseRow):
    now: datetime
    series: list[SeriesPoint]
    snapshots: list[SnapshotOut]
    upcoming: list[SessionOut]
    alert: AlertOut | None
