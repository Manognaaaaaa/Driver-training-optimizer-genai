"""Alert rules driven by hand-made forecasts, then the seed-42 scenarios after 20 simulated weeks."""

from datetime import date, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.models import Alert, AuditLog, Course, ForecastSnapshot
from app.services import alerts
from app.services.forecasting import CourseForecast, Projection
from app.services.tracking import CourseFacts
from app.simulator.clock import get_sim_now
from app.simulator.engine import advance
from app.simulator.report import memory_session
from app.simulator.seed import seed_database

NOW = datetime(2026, 3, 1)
SHORT = {"medium": "capacity_gap", "high": "capacity_gap"}


def make_fc(risk: str, projected: float = 150, target: int = 200, shortfall: str | None = "__auto__") -> CourseForecast:
    facts = CourseFacts(course_id=1, code="X", name="X", target=target, attended=60, completed_sessions=8,
                        pace=70, future_sessions=10, booked_future=20, free_future=100, pool_size=250,
                        pool_left=190)
    short = SHORT.get(risk) if shortfall == "__auto__" else shortfall
    return CourseForecast(facts=facts, show_up=0.7, fill=0.9, fleet_show_up=0.75, fleet_fill=0.9,
                          projection=Projection(projected, projected - 10, projected + 10, 0.3, 6.0),
                          risk_level=risk, shortfall_type=short, reasons=[{"code": "projected_short"}])


@pytest.fixture
def course(db):
    seed_database(db, 42)
    return db.scalars(select(Course).where(Course.code == "DD")).one()


def snapshot(db, course_id: int, risk: str, day: date) -> None:
    db.add(ForecastSnapshot(course_id=course_id, sim_date=day, attended=0, target=0, projected=0, low=0, high=0,
                            p_hit=0, risk_level=risk, details={}))
    db.flush()


def system_actions(db) -> list[str]:
    db.flush()
    return db.scalars(select(AuditLog.action).where(AuditLog.actor == "system").order_by(AuditLog.id)).all()


def test_low_risk_opens_nothing(db, course):
    assert alerts.apply_forecast(db, course.id, make_fc("low"), NOW, weekly=False) is None
    assert alerts.active_alert(db, course.id) is None


def test_open_update_and_no_change(db, course):
    assert alerts.apply_forecast(db, course.id, make_fc("medium"), NOW, weekly=False) == "opened"
    a = alerts.active_alert(db, course.id)
    assert (a.status, a.risk_level, a.shortfall_type) == ("open", "medium", "capacity_gap")

    # same numbers: nothing happens
    assert alerts.apply_forecast(db, course.id, make_fc("medium"), NOW, weekly=False) is None
    # worse: the same alert is updated, not a second one
    later = NOW + timedelta(days=7)
    assert alerts.apply_forecast(db, course.id, make_fc("high", projected=120), later, weekly=False) == "updated"
    assert db.scalar(select(func.count()).select_from(Alert)) == 1
    assert (a.risk_level, a.details["projected"], a.updated_at) == ("high", 120, later)
    assert system_actions(db) == ["alert_opened", "alert_updated"]


def test_auto_resolves_after_two_settled_weeks_only(db, course):
    alerts.apply_forecast(db, course.id, make_fc("high"), NOW, weekly=True)
    a = alerts.active_alert(db, course.id)

    snapshot(db, course.id, "low", date(2026, 3, 7))
    assert alerts.apply_forecast(db, course.id, make_fc("low"), NOW, weekly=True) == "updated"
    assert a.status == "open" and a.risk_level == "low"

    # a manual recompute never resolves, even with two low weeks
    snapshot(db, course.id, "achieved", date(2026, 3, 14))
    alerts.apply_forecast(db, course.id, make_fc("low"), NOW, weekly=False)
    assert a.status == "open"

    assert alerts.apply_forecast(db, course.id, make_fc("low"), NOW, weekly=True) == "resolved"
    assert a.status == "resolved" and a.resolved_at == NOW
    assert "alert_auto_resolved" in system_actions(db)

    # at risk again later: a new alert
    assert alerts.apply_forecast(db, course.id, make_fc("high"), NOW, weekly=True) == "opened"
    assert db.scalar(select(func.count()).select_from(Alert)) == 2


def test_locked_alert_is_not_overwritten_but_marked_stale(db, course):
    alerts.apply_forecast(db, course.id, make_fc("high", projected=150), NOW, weekly=False)
    a = alerts.active_alert(db, course.id)
    a.status = "planning"
    db.flush()

    # a small move (under 10% of the 200 target) changes nothing
    assert alerts.apply_forecast(db, course.id, make_fc("high", projected=160), NOW, weekly=False) is None
    assert "stale" not in a.details

    # a big move marks it stale and keeps the original numbers
    assert alerts.apply_forecast(db, course.id, make_fc("high", projected=185), NOW, weekly=True) == "stale"
    assert a.details["stale"] is True and a.details["projected"] == 150 and a.details["latest"]["projected"] == 185
    assert a.status == "planning" and a.risk_level == "high"

    # planning is never auto-resolved
    snapshot(db, course.id, "low", date(2026, 3, 7))
    snapshot(db, course.id, "low", date(2026, 3, 14))
    alerts.apply_forecast(db, course.id, make_fc("low", projected=210), NOW, weekly=True)
    assert a.status == "planning" and a.details["latest"]["risk_level"] == "low"
    assert system_actions(db) == ["alert_opened", "alert_marked_stale", "alert_stale_updated"]


def test_recompute_course_unknown_is_404(db, course):
    from app.services.errors import DomainError
    with pytest.raises(DomainError):
        alerts.recompute_course(db, 9999)


# ---- seed 42 after 20 simulated weeks ------------------------------------------------------

@pytest.fixture(scope="module")
def week20():
    db = memory_session()
    seed_database(db, 42)
    advance(db, 140)
    yield db
    db.close()


def test_scenario_courses_are_at_risk_after_20_weeks(week20):
    db = week20
    from app.services.forecasting import forecast_all
    by_code = {fc.facts.code: fc for fc in forecast_all(db, get_sim_now(db)).values()}
    assert by_code["FA"].risk_level in ("medium", "high") and by_code["FA"].shortfall_type == "capacity_gap"
    assert by_code["FE"].risk_level in ("medium", "high") and by_code["FE"].shortfall_type == "attendance_gap"
    for code in ("DD", "CS", "EV"):
        assert by_code[code].risk_level not in ("medium", "high"), code
    # Hazmat is tight on drivers: when it is at risk, the pool is the reason, never attendance
    hz = by_code["HZ"]
    if hz.risk_level in ("medium", "high"):
        assert hz.shortfall_type == "pool_gap" and hz.reasons


def test_weekly_hook_wrote_snapshots_and_alerts(week20):
    db = week20
    weeks = db.scalar(select(func.count(func.distinct(ForecastSnapshot.sim_date))))
    assert weeks == 20
    assert db.scalar(select(func.count()).select_from(ForecastSnapshot)) == 20 * 6
    open_codes = set(db.scalars(
        select(Course.code).join(Alert, Alert.course_id == Course.id).where(Alert.status != "resolved")))
    assert {"FA", "FE"} <= open_codes
    assert not {"DD", "CS", "EV"} & open_codes
    assert db.scalar(select(func.count()).select_from(AuditLog).where(
        AuditLog.actor == "system", AuditLog.action == "alert_opened")) >= 2


# ---- re-planning an approved alert that is still behind ------------------------------------------

from dataclasses import replace  # noqa: E402

from app.config import get_settings  # noqa: E402


def fc_p(risk: str, p_hit: float) -> CourseForecast:
    fc = make_fc(risk)
    return replace(fc, projection=replace(fc.projection, p_hit=p_hit))


def approve_at(db, course, when: datetime, p_hit_before: float = 0.2) -> Alert:
    """An approved alert as decisions.approve leaves it."""
    alerts.apply_forecast(db, course.id, fc_p("high", p_hit_before), when, weekly=False)
    a = alerts.active_alert(db, course.id)
    a.status = "approved"
    a.details = {**a.details, "approved": {"plan_id": 7, "at": when.isoformat(), "p_hit_before": p_hit_before,
                                           "p_hit_after": p_hit_before + 0.05}}
    db.flush()
    return a


def test_reopens_approved_alert_still_behind(db, course):
    old = approve_at(db, course, NOW)
    later = NOW + timedelta(days=14)
    assert alerts.apply_forecast(db, course.id, fc_p("high", 0.25), later, weekly=True) == "replanned"
    new = alerts.active_alert(db, course.id)
    assert new.id != old.id and new.status == "open"
    assert new.details["follows"] == {"alert_id": old.id, "approved_at": NOW.isoformat(), "plan_id": 7,
                                      "p_hit_at_approval": 0.2, "p_hit_now": 0.25}
    assert (old.status, old.resolved_at) == ("resolved", later)
    assert old.details["closed_as"] == "approved_insufficient" and old.details["followed_by"] == new.id
    assert system_actions(db)[-2:] == ["alert_closed_insufficient", "alert_reopened"]


def test_does_not_reopen_before_two_weeks(db, course):
    approve_at(db, course, NOW)
    assert alerts.apply_forecast(db, course.id, fc_p("high", 0.2), NOW + timedelta(days=13), weekly=True) != "replanned"
    assert alerts.active_alert(db, course.id).status == "approved"


def test_does_not_reopen_when_improving(db, course):
    approve_at(db, course, NOW, p_hit_before=0.2)
    # still medium risk, but p_hit rose by 0.15 since approval: the plan is working
    assert alerts.apply_forecast(db, course.id, fc_p("medium", 0.35), NOW + timedelta(days=21),
                                 weekly=True) != "replanned"
    assert alerts.active_alert(db, course.id).status == "approved"


def test_does_not_reopen_when_risk_is_low(db, course):
    approve_at(db, course, NOW, p_hit_before=0.75)
    assert alerts.apply_forecast(db, course.id, fc_p("low", 0.8), NOW + timedelta(days=21),
                                 weekly=True) != "replanned"


def test_one_reopen_per_course_every_four_weeks(db, course):
    approve_at(db, course, NOW)
    first = NOW + timedelta(days=14)
    assert alerts.apply_forecast(db, course.id, fc_p("high", 0.2), first, weekly=True) == "replanned"
    # the new alert is planned and approved at once, then is still behind two weeks later
    second = alerts.active_alert(db, course.id)
    second.status = "approved"
    second.details = {**second.details, "approved": {"plan_id": 8, "at": first.isoformat(), "p_hit_before": 0.2}}
    db.flush()
    assert alerts.apply_forecast(db, course.id, fc_p("high", 0.2), first + timedelta(days=14),
                                 weekly=True) != "replanned"
    assert alerts.active_alert(db, course.id).id == second.id
    # four weeks after the last reopen it may reopen again
    assert alerts.apply_forecast(db, course.id, fc_p("high", 0.2), first + timedelta(days=28),
                                 weekly=True) == "replanned"
    assert alerts.active_alert(db, course.id).details["follows"]["alert_id"] == second.id


def test_manual_recompute_never_reopens(db, course):
    approve_at(db, course, NOW)
    assert alerts.apply_forecast(db, course.id, fc_p("high", 0.2), NOW + timedelta(days=21),
                                 weekly=False) != "replanned"


def test_replanning_can_be_switched_off(db, course, monkeypatch):
    monkeypatch.setattr(get_settings(), "REPLAN_APPROVED_ALERTS", False)
    approve_at(db, course, NOW)
    assert alerts.apply_forecast(db, course.id, fc_p("high", 0.2), NOW + timedelta(days=21),
                                 weekly=True) != "replanned"
    assert alerts.active_alert(db, course.id).status == "approved"
