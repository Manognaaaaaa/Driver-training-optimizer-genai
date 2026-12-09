"""Read models for the tracking API: course rows, the fleet summary, course detail and alerts.

Everything is computed live at sim now, so the numbers always match the data. Snapshots are history.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta

from sqlalchemy import case, select
from sqlalchemy.orm import Session

from app.models import Alert, Course, ForecastSnapshot
from app.models.planning import RISK_LEVELS
from app.schemas.tracking import AlertOut, CourseDetail, CourseRow, SeriesPoint, SnapshotOut, Summary
from app.services import sessions as session_svc
from app.services.alerts import AT_RISK
from app.services.common import get_or_404, sim_now
from app.services.forecasting import CourseForecast, forecast_all
from app.services.pagination import PageParams, paginate
from app.services.tracking import Pace, fleet_series, weekly_series
from app.simulator import rules


def _active_alerts(db: Session) -> dict[int, Alert]:
    out: dict[int, Alert] = {}
    for a in db.scalars(select(Alert).where(Alert.status != "resolved").order_by(Alert.id)):
        out[a.course_id] = a
    return out


def course_row(fc: CourseForecast, alert: Alert | None) -> CourseRow:
    f, p = fc.facts, fc.projection
    return CourseRow(
        course_id=f.course_id, code=f.code, name=f.name, target=f.target, attended=f.attended,
        completion=f.attended / f.target if f.target else 0.0, pace=round(f.pace, 1), gap=f.gap,
        projected=round(p.projected, 1), low=round(p.low, 1), high=round(p.high, 1), p_hit=round(p.p_hit, 3),
        risk_level=fc.risk_level, shortfall_type=fc.shortfall_type, show_up=round(fc.show_up, 3),
        fill=round(fc.fill, 3), fleet_show_up=round(fc.fleet_show_up, 3), completed_sessions=f.completed_sessions,
        future_sessions=f.future_sessions, booked_future=f.booked_future, free_future=f.free_future,
        pool_size=f.pool_size, pool_left=f.pool_left, reasons=fc.reasons,
        alert_id=alert.id if alert else None, alert_status=alert.status if alert else None,
    )


def rows_from(db: Session, forecasts: dict[int, CourseForecast]) -> list[CourseRow]:
    active = _active_alerts(db)
    rows = [course_row(fc, active.get(cid)) for cid, fc in forecasts.items()]
    order = {r: i for i, r in enumerate(("high", "medium", "insufficient_data", "low", "achieved"))}
    return sorted(rows, key=lambda r: (order.get(r.risk_level, 9), -r.gap, r.name))


def course_rows(db: Session) -> list[CourseRow]:
    return rows_from(db, forecast_all(db, sim_now(db)))


def summary(db: Session) -> Summary:
    now = sim_now(db)
    forecasts = forecast_all(db, now)
    target = sum(fc.facts.target for fc in forecasts.values())
    attended = sum(fc.facts.attended for fc in forecasts.values())
    by_risk = Counter(fc.risk_level for fc in forecasts.values())
    return Summary(
        now=now, target=target, attended=attended, completion=attended / target if target else 0.0,
        expected=Pace(rules.SIM_YEAR).share(now.date() - timedelta(days=1)), courses=len(forecasts),
        at_risk=sum(by_risk[r] for r in AT_RISK), by_risk={r: by_risk.get(r, 0) for r in RISK_LEVELS},
        open_alerts=len(_active_alerts(db)),
        series=[SeriesPoint(**p.__dict__) for p in fleet_series({c: fc.facts for c, fc in forecasts.items()}, now)],
    )


def alert_out(alert: Alert, course: Course, now: datetime | None = None) -> AlertOut:
    """`now` is sim now; the age is counted from when the alert opened (0 when now is unknown)."""
    age = max(0, (now.date() - alert.opened_at.date()).days) if now else 0
    return AlertOut(
        id=alert.id, course_id=course.id, course_code=course.code, course_name=course.name, status=alert.status,
        risk_level=alert.risk_level, shortfall_type=alert.shortfall_type, stale=bool(alert.details.get("stale")),
        details=alert.details, opened_at=alert.opened_at, updated_at=alert.updated_at, resolved_at=alert.resolved_at,
        age_days=age, has_message=bool(alert.details.get("message")),
    )


def course_detail(db: Session, course_id: int) -> CourseDetail:
    course = get_or_404(db, Course, course_id, "Course")
    now = sim_now(db)
    fc = forecast_all(db, now)[course.id]
    alert = _active_alerts(db).get(course.id)
    snaps = db.scalars(select(ForecastSnapshot).where(ForecastSnapshot.course_id == course.id)
                       .order_by(ForecastSnapshot.sim_date)).all()
    upcoming, _ = session_svc.list_sessions(db, PageParams(limit=50, sort="start"), course_id=course.id,
                                            start=now, status="scheduled")
    return CourseDetail(
        **course_row(fc, alert).model_dump(), now=now,
        series=[SeriesPoint(**p.__dict__) for p in weekly_series(fc.facts.target, fc.facts.attended_by_day, now)],
        snapshots=[SnapshotOut(sim_date=s.sim_date, attended=s.attended, projected=s.projected, low=s.low,
                               high=s.high, p_hit=s.p_hit, risk_level=s.risk_level) for s in snaps],
        upcoming=upcoming, alert=alert_out(alert, course, now) if alert else None,
    )


# The inbox order (Phase 9): alerts waiting for a decision first, then open ones, settled ones last.
INBOX_ORDER = ("plans_ready", "open", "planning", "no_valid_plans", "rejected", "approved", "resolved")
STATUS_RANK = case({s: i for i, s in enumerate(INBOX_ORDER)}, value=Alert.status, else_=len(INBOX_ORDER))

ALERT_SORT = {"opened_at": Alert.opened_at, "updated_at": Alert.updated_at, "risk_level": Alert.risk_level,
              "status": Alert.status, "course": Course.name}


def list_alerts(db: Session, params: PageParams, status: str | None = None, risk_level: str | None = None,
                course_id: int | None = None, active: bool | None = None) -> tuple[list[AlertOut], int]:
    stmt = select(Alert, Course).join(Course, Course.id == Alert.course_id)
    if status:
        stmt = stmt.where(Alert.status == status)
    if active is True:
        stmt = stmt.where(Alert.status != "resolved")
    elif active is False:
        stmt = stmt.where(Alert.status == "resolved")
    if risk_level:
        stmt = stmt.where(Alert.risk_level == risk_level)
    if course_id:
        stmt = stmt.where(Alert.course_id == course_id)
    rows, total = paginate(db, stmt, params, ALERT_SORT, [STATUS_RANK, Alert.updated_at.desc(), Alert.id.desc()])
    now = sim_now(db)
    return [alert_out(a, c, now) for a, c in rows], total


def alert_detail(db: Session, alert_id: int) -> AlertOut:
    alert = get_or_404(db, Alert, alert_id, "Alert")
    return alert_out(alert, db.get(Course, alert.course_id), sim_now(db))
