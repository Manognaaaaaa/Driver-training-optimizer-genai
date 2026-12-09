"""Phase 9 inbox API: list order, alert age, and the ranked plans with plain-English actions."""

from __future__ import annotations

from datetime import timedelta

from app.models import Alert, SimState
from tests.test_decisions import ready  # noqa: F401  (fixture)
from tests.test_solver import NOW, world  # noqa: F401  (fixture)
from tests.test_strategist import planner  # noqa: F401  (fixture)


def test_plans_endpoint(client, ready):  # noqa: F811
    alert = ready["alert"]
    out = client.get(f"/api/alerts/{alert.id}/plans").json()
    assert out["run_id"] == ready["run"].id and out["alert_status"] == "plans_ready"
    assert out["message"]["source"] == "template" and out["message"]["title"]
    assert [p["rank"] for p in out["plans"]] == list(range(1, len(out["plans"]) + 1))
    first = out["plans"][0]
    assert first["tag"] and first["headline"] and first["tradeoff"] and first["scores"]["p_hit_after"] >= 0
    texts = [a["text"] for p in out["plans"] for a in p["actions"]]
    assert texts and all(t.split()[0] in ("Book", "Move", "Add") for t in texts)
    assert any("Defensive Driving" in t for t in texts)
    assert "driver_id" not in str(out["plans"])


def test_inbox_order_and_age(client, db, ready):  # noqa: F811
    db.get(SimState, 1).now = NOW + timedelta(days=10)
    other = Alert(course_id=ready["alert"].course_id,
                  status="approved", risk_level="medium", shortfall_type="capacity_gap", details={},
                  opened_at=NOW, updated_at=NOW + timedelta(days=5))
    db.add(other)
    db.commit()
    items = client.get("/api/alerts").json()["items"]
    assert [a["status"] for a in items] == ["plans_ready", "approved"]
    assert items[0]["age_days"] == 10 and items[0]["has_message"] is True
    assert items[1]["has_message"] is False


def test_plans_endpoint_without_runs(client, world):  # noqa: F811
    out = client.get(f"/api/alerts/{world['alert'].id}/plans").json()
    assert out["plans"] == [] and out["message"] is None and out["run_id"] is None
    assert client.get("/api/alerts/9999/plans").status_code == 404
