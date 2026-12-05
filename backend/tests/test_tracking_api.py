"""Tracking and alerts API on seed 42 after 20 simulated weeks."""

import pytest
from sqlalchemy import func, select

from app.models import Alert, AuditLog


@pytest.fixture
def week20(client):
    assert client.post("/api/sim/reset", json={"seed": 42}).status_code == 200
    for _ in range(5):
        assert client.post("/api/sim/advance", json={"days": 28}).status_code == 200
    return client


def test_summary(week20):
    s = week20.get("/api/tracking/summary").json()
    assert s["courses"] == 6 and s["at_risk"] >= 2 and s["open_alerts"] >= 2
    assert 0 < s["completion"] < 1 and 0.3 < s["expected"] < 0.45
    assert sum(s["by_risk"].values()) == 6
    past = [p for p in s["series"] if p["actual"] is not None]
    assert len(past) == 20 and past[-1]["actual"] <= s["attended"]
    assert s["series"][-1]["pace"] == s["target"]


def test_course_rows_and_detail(week20):
    rows = week20.get("/api/tracking/courses").json()
    by_code = {r["code"]: r for r in rows}
    assert rows[0]["risk_level"] == "high"   # most urgent first
    fa = by_code["FA"]
    assert fa["shortfall_type"] == "capacity_gap" and fa["alert_status"] == "open"
    assert fa["low"] <= fa["projected"] <= fa["high"]
    assert any(r["code"] == "seats_short" for r in fa["reasons"])
    assert by_code["FE"]["shortfall_type"] == "attendance_gap"
    assert any(r["code"] == "low_show_up" for r in by_code["FE"]["reasons"])

    d = week20.get(f"/api/tracking/courses/{fa['course_id']}").json()
    assert d["code"] == "FA" and len(d["snapshots"]) == 20
    assert d["alert"]["id"] == fa["alert_id"]
    assert all(s["status"] == "scheduled" and s["start"] >= d["now"] for s in d["upcoming"])
    assert week20.get("/api/tracking/courses/9999").status_code == 404


def test_alerts_list_and_detail(week20):
    page = week20.get("/api/alerts?active=true").json()
    assert page["total"] >= 2
    a = page["items"][0]
    assert a["course_name"] and a["details"]["reasons"]
    assert week20.get(f"/api/alerts/{a['id']}").json()["id"] == a["id"]
    assert week20.get("/api/alerts?risk_level=high").status_code == 200
    assert week20.get("/api/alerts?status=bogus").status_code == 422
    assert week20.get("/api/alerts/9999").json()["code"] == "not_found"


def test_recompute_twice_changes_nothing_the_second_time(week20, engine):
    from sqlalchemy.orm import Session
    week20.post("/api/tracking/recompute")   # catches up with sessions finished since Sunday
    with Session(engine) as db:
        before = db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.actor == "system"))
    rows = week20.post("/api/tracking/recompute").json()
    assert len(rows) == 6
    with Session(engine) as db:
        after = db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.actor == "system"))
        assert after == before
        assert db.scalar(select(func.count()).select_from(Alert)) >= 2
