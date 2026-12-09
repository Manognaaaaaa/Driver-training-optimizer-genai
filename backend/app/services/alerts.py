"""Alerts: open, update, mark stale or auto-resolve one alert per course from the forecast.

Runs from the simulator's weekly hook (with a forecast snapshot per course) and from
recompute_courses / recompute_course / recompute_all (Phase 8 disruptions), which never write snapshots, so a manual
recompute is never counted as one of the "weeks in a row" needed to auto-resolve.
Every change is audited with actor "system" (CLAUDE.md rule 9).

Re-planning: an approved alert stays locked while its plan works. If, REPLAN_AFTER_DAYS after approval,
the course is still medium or high risk and p_hit has not risen by REPLAN_MIN_PHIT_GAIN, the weekly hook
closes it (resolved, details.closed_as = "approved_insufficient") and opens a new alert that links back
(details.follows), at most once per course per REPLAN_COOLDOWN_DAYS. Setting REPLAN_APPROVED_ALERTS.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Alert, ForecastSnapshot
from app.live.bus import alert_changed
from app.services import audit
from app.services.common import sim_now
from app.services.errors import not_found
from app.services.forecasting import CourseForecast, forecast_all
from app.simulator import rules

AT_RISK = ("medium", "high")
EDITABLE = ("open", "rejected", "no_valid_plans")      # the forecast may overwrite these
LOCKED = ("planning", "plans_ready", "approved")        # a trainer is working on these
RESOLVABLE = ("open", "rejected", "no_valid_plans", "approved")
SETTLED = ("low", "achieved")


def active_alert(db: Session, course_id: int) -> Alert | None:
    return db.scalars(
        select(Alert).where(Alert.course_id == course_id, Alert.status != "resolved").order_by(Alert.id.desc())
    ).first()


NOTIFY = {"alert_opened": "opened", "alert_auto_resolved": "resolved", "alert_reopened": "opened"}


def _audit(db: Session, action: str, alert: Alert, **details: Any) -> None:
    audit.record(db, action, "alert", alert.id, actor="system", course_id=alert.course_id, **details)
    alert_changed(db, alert, NOTIFY.get(action, action.removeprefix("alert_")), notify=action in NOTIFY)


def _latest(fc: CourseForecast, now: datetime) -> dict[str, Any]:
    p = fc.projection
    return {"risk_level": fc.risk_level, "shortfall_type": fc.shortfall_type, "projected": round(p.projected, 1),
            "low": round(p.low, 1), "high": round(p.high, 1), "p_hit": round(p.p_hit, 3), "at": now.isoformat()}


def _settled_weeks(db: Session, course_id: int) -> bool:
    risks = db.scalars(
        select(ForecastSnapshot.risk_level).where(ForecastSnapshot.course_id == course_id)
        .order_by(ForecastSnapshot.sim_date.desc(), ForecastSnapshot.id.desc()).limit(rules.RESOLVE_WEEKS)
    ).all()
    return len(risks) == rules.RESOLVE_WEEKS and all(r in SETTLED for r in risks)


def _last_reopen(db: Session, course_id: int) -> datetime | None:
    """When this course last got an alert by re-planning (an alert that follows an approved one)."""
    rows = db.scalars(select(Alert).where(Alert.course_id == course_id).order_by(Alert.id.desc())).all()
    return next((a.opened_at for a in rows if (a.details or {}).get("follows")), None)


def _should_replan(db: Session, alert: Alert, fc: CourseForecast, now: datetime) -> bool:
    """An approved alert is re-planned when, 2 weeks after approval, the course is still medium or high
    risk and p_hit has not risen by REPLAN_MIN_PHIT_GAIN since approval (counted from p_hit just before
    the plan was applied, so the plan's own lift counts). At most one re-plan per course per cooldown."""
    if not get_settings().REPLAN_APPROVED_ALERTS or fc.risk_level not in AT_RISK:
        return False
    approved = (alert.details or {}).get("approved") or {}
    if not approved.get("at") or approved.get("p_hit_before") is None:
        return False
    if now - datetime.fromisoformat(approved["at"]) < timedelta(days=rules.REPLAN_AFTER_DAYS):
        return False
    if round(fc.projection.p_hit - approved["p_hit_before"], 3) >= rules.REPLAN_MIN_PHIT_GAIN:
        return False
    last = _last_reopen(db, alert.course_id)
    return last is None or now - last >= timedelta(days=rules.REPLAN_COOLDOWN_DAYS)


def _replan(db: Session, old: Alert, fc: CourseForecast, now: datetime) -> str:
    """Close the approved alert as not enough and open a new one for the course that links back to it."""
    approved = old.details["approved"]
    p_now = round(fc.projection.p_hit, 3)
    follows = {"alert_id": old.id, "approved_at": approved["at"], "plan_id": approved.get("plan_id"),
               "p_hit_at_approval": approved["p_hit_before"], "p_hit_now": p_now}
    new = Alert(course_id=old.course_id, status="open", risk_level=fc.risk_level,
                shortfall_type=fc.shortfall_type or old.shortfall_type, details={**fc.details(), "follows": follows},
                opened_at=now, updated_at=now)
    db.add(new)
    db.flush()
    old.status, old.resolved_at, old.updated_at = "resolved", now, now
    old.details = {**old.details, "closed_as": "approved_insufficient", "followed_by": new.id}
    _audit(db, "alert_closed_insufficient", old, followed_by=new.id, p_hit_at_approval=approved["p_hit_before"],
           p_hit_now=p_now, risk_level=fc.risk_level)
    _audit(db, "alert_reopened", new, follows=old.id, risk_level=fc.risk_level, shortfall_type=new.shortfall_type,
           projected=new.details["projected"], target=new.details["target"], p_hit=new.details["p_hit"])
    return "replanned"


def apply_forecast(db: Session, course_id: int, fc: CourseForecast, now: datetime, weekly: bool) -> str | None:
    """Apply one course's forecast to its alert. Returns what happened, or None."""
    alert = active_alert(db, course_id)
    details = fc.details()

    if alert is None:
        if fc.risk_level not in AT_RISK:
            return None
        alert = Alert(course_id=course_id, status="open", risk_level=fc.risk_level,
                      shortfall_type=fc.shortfall_type, details=details, opened_at=now, updated_at=now)
        db.add(alert)
        db.flush()
        _audit(db, "alert_opened", alert, risk_level=fc.risk_level, shortfall_type=fc.shortfall_type,
               projected=details["projected"], target=details["target"], p_hit=details["p_hit"])
        return "opened"

    action = None
    if alert.status in EDITABLE:
        new_risk = alert.risk_level if fc.risk_level == "insufficient_data" else fc.risk_level
        new_short = fc.shortfall_type or alert.shortfall_type
        changed = {k: [old, new] for k, old, new in (
            ("risk_level", alert.risk_level, new_risk), ("shortfall_type", alert.shortfall_type, new_short),
        ) if old != new}
        if changed or alert.details != details:
            old_projected = alert.details.get("projected")
            alert.risk_level, alert.shortfall_type, alert.details, alert.updated_at = new_risk, new_short, details, now
            _audit(db, "alert_updated", alert, changes=changed, projected=[old_projected, details["projected"]])
            action = "updated"
    elif alert.status in LOCKED:
        base = alert.details.get("projected", details["projected"])
        moved = abs(details["projected"] - base) >= rules.STALE_SHIFT * max(details["target"], 1)
        risk_moved = fc.risk_level not in ("insufficient_data", alert.risk_level)
        if moved or risk_moved:
            latest = _latest(fc, now)
            first = not alert.details.get("stale")
            old_latest = {k: v for k, v in alert.details.get("latest", {}).items() if k != "at"}
            if first or old_latest != {k: v for k, v in latest.items() if k != "at"}:
                alert.details, alert.updated_at = {**alert.details, "stale": True, "latest": latest}, now
                _audit(db, "alert_marked_stale" if first else "alert_stale_updated", alert,
                       projected_at_lock=base, projected_now=latest["projected"], risk_now=fc.risk_level)
                action = "stale"

    if weekly and alert.status == "approved" and _should_replan(db, alert, fc, now):
        return _replan(db, alert, fc, now)

    if weekly and alert.status in RESOLVABLE and _settled_weeks(db, course_id):
        alert.status, alert.resolved_at, alert.updated_at = "resolved", now, now
        _audit(db, "alert_auto_resolved", alert, risk_level=fc.risk_level, weeks=rules.RESOLVE_WEEKS)
        action = "resolved"
    return action


def on_week_end(db: Session, now: datetime) -> dict[int, str | None]:
    """Weekly hook: store a snapshot per course, then open, update or resolve alerts."""
    forecasts = forecast_all(db, now)
    week_end = (now - timedelta(days=1)).date()
    for course_id, fc in forecasts.items():
        p = fc.projection
        db.add(ForecastSnapshot(
            course_id=course_id, sim_date=week_end, attended=fc.facts.attended, target=fc.facts.target,
            projected=round(p.projected, 2), low=round(p.low, 2), high=round(p.high, 2), p_hit=round(p.p_hit, 4),
            risk_level=fc.risk_level,
            details={**fc.details(), "shortfall_type": fc.shortfall_type},
        ))
    db.flush()
    return {cid: apply_forecast(db, cid, fc, now, weekly=True) for cid, fc in forecasts.items()}


def recompute_all(db: Session) -> dict[int, CourseForecast]:
    now = sim_now(db)
    forecasts = forecast_all(db, now)
    for course_id, fc in forecasts.items():
        apply_forecast(db, course_id, fc, now, weekly=False)
    db.commit()
    return forecasts


def recompute_courses(db: Session, course_ids: Iterable[int]) -> dict[int, str | None]:
    """Disruption hook (Phase 8): refresh the alerts of these courses from one fresh forecast, then
    commit. Returns what happened to each course's alert (opened, updated, resolved or None)."""
    now = sim_now(db)
    forecasts = forecast_all(db, now)
    ids = sorted(set(course_ids))
    if any(cid not in forecasts for cid in ids):
        raise not_found("Course")
    actions = {cid: apply_forecast(db, cid, forecasts[cid], now, weekly=False) for cid in ids}
    db.commit()
    return actions


def recompute_course(db: Session, course_id: int) -> CourseForecast:
    """Refresh one course's alert from a fresh forecast."""
    now = sim_now(db)
    forecasts = forecast_all(db, now)
    if course_id not in forecasts:
        raise not_found("Course")
    apply_forecast(db, course_id, forecasts[course_id], now, weekly=False)
    db.commit()
    return forecasts[course_id]
