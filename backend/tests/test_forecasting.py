"""Forecast math on small hand-made cases with known answers."""

import math
from datetime import date

import pytest

from app.services import forecasting as fc
from app.services.tracking import CourseFacts, WeekStat


def test_ewma_weights_recent_weeks_more():
    assert fc.ewma([]) is None
    assert fc.ewma([0.5]) == 0.5
    # 0.3 * 1.0 + 0.7 * 0.5 = 0.65, then 0.3 * 0.0 + 0.7 * 0.65 = 0.455
    assert fc.ewma([0.5, 1.0, 0.0]) == pytest.approx(0.455)


def test_shrink_pulls_small_samples_to_the_fleet_rate():
    assert fc.shrink(None, 0, 0.8) == 0.8
    assert fc.shrink(0.5, 20, 0.8, prior=20) == pytest.approx(0.65)
    assert fc.shrink(0.5, 1000, 0.8, prior=20) == pytest.approx(0.5, abs=0.01)


def test_project_known_answer():
    # 50 + 20 x 0.8 + 40 x 0.5 x 0.8 = 82. Var = 20 x 0.8 x 0.2 + 40 x 0.4 x 0.6 = 3.2 + 9.6 = 12.8
    p = fc.project(attended=50, target=82, booked=20, free=40, show=0.8, fill=0.5)
    assert p.projected == pytest.approx(82)
    assert p.sd == pytest.approx(math.sqrt(12.8))
    assert p.low == pytest.approx(82 - 1.645 * math.sqrt(12.8))
    assert p.high == pytest.approx(82 + 1.645 * math.sqrt(12.8))
    # target equal to the mean: the continuity correction puts p_hit a little above one half
    assert p.p_hit == pytest.approx(1 - fc.normal_cdf(-0.5 / math.sqrt(12.8)))
    assert 0.5 < p.p_hit < 0.6


def test_project_range_is_clipped_to_possible_values():
    p = fc.project(attended=10, target=20, booked=2, free=0, show=0.5, fill=0.5)
    assert p.low >= 10 and p.high <= 12


def test_project_pool_cap():
    # seat formula: 50 + 20 x 0.9 + 100 x 0.81 = 149, but only 30 drivers are left
    p = fc.project(attended=50, target=100, booked=20, free=100, show=0.9, fill=0.9, pool_left=30)
    assert p.projected == 80 and p.high == 80
    assert p.low == pytest.approx(80 - 1.645 * p.sd)   # the range keeps its width below the cap
    assert p.p_hit == 0.0


def test_project_already_at_target():
    assert fc.project(100, 100, 0, 0, 0.8, 0.8).p_hit == 1.0


@pytest.mark.parametrize("attended,completed,p_hit,expected", [
    (100, 10, 0.0, "achieved"),
    (10, 2, 0.1, "insufficient_data"),
    (10, 5, 0.49, "high"),
    (10, 5, 0.5, "medium"),
    (10, 5, 0.8, "medium"),
    (10, 5, 0.81, "low"),
])
def test_risk_level(attended, completed, p_hit, expected):
    assert fc.risk_level(attended, 100, completed, p_hit) == expected


@pytest.mark.parametrize("risk,gap,seats,pool,expected", [
    ("low", 50, 10, 10, None),
    ("achieved", 0, 0, 0, None),
    ("high", 50, 100, 40, "pool_gap"),       # pool wins over capacity
    ("high", 50, 30, 40, "pool_gap"),
    ("medium", 50, 30, 200, "capacity_gap"),
    ("high", 50, 120, 200, "attendance_gap"),
])
def test_shortfall_type(risk, gap, seats, pool, expected):
    assert fc.shortfall_type(risk, gap, seats, pool) == expected


def _facts(**kw):
    base = dict(course_id=1, code="X", name="X", target=100, attended=40, completed_sessions=6, pace=50.0,
                future_sessions=5, booked_future=10, free_future=50, pool_size=200, pool_left=150)
    base.update(kw)
    return CourseFacts(**base)


def test_rates_from_history():
    history = [WeekStat(date(2026, 1, 3), finished=10, attended=5, seats=12, booked=10),
               WeekStat(date(2026, 1, 10), finished=10, attended=10, seats=12, booked=10)]
    # raw show-up = 0.3 x 1.0 + 0.7 x 0.5 = 0.65 over 20 bookings, shrunk 50/50 to 0.85
    assert fc.show_up_rate(history, 0.85) == pytest.approx(0.75)
    assert fc.show_up_rate([], 0.85) == 0.85
    assert fc.fill_rate(history, 0.5) == pytest.approx((24 * 10 / 12 + 20 * 0.5) / 44)


def test_forecast_capacity_gap_course():
    f = _facts(attended=40, booked_future=10, free_future=20, history=[
        WeekStat(date(2026, 1, 3), finished=40, attended=36, seats=40, booked=40)])
    out = fc.forecast_from_facts(f, 0.8, 0.9)
    assert out.risk_level == "high" and out.shortfall_type == "capacity_gap"
    codes = {r["code"] for r in out.reasons}
    assert {"behind_pace", "seats_short", "projected_short"} <= codes


def test_forecast_attendance_gap_course():
    f = _facts(attended=40, booked_future=30, free_future=90, history=[
        WeekStat(date(2026, 1, 3), finished=100, attended=40, seats=100, booked=100)])
    out = fc.forecast_from_facts(f, 0.8, 0.9)
    assert out.risk_level == "high" and out.shortfall_type == "attendance_gap"
    low = next(r for r in out.reasons if r["code"] == "low_show_up")
    assert low["value"] < 0.55 and low["fleet"] == 0.8


def test_forecast_healthy_course_is_low():
    f = _facts(attended=55, booked_future=30, free_future=90, history=[
        WeekStat(date(2026, 1, 3), finished=100, attended=85, seats=100, booked=100)])
    out = fc.forecast_from_facts(f, 0.8, 0.9)
    assert out.risk_level == "low" and out.shortfall_type is None
    assert out.details()["p_hit"] > 0.8
