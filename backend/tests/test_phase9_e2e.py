"""Phase 9 end to end, with a FakeLLMClient only (rule 7):
open alert -> planner run -> ranked plans -> grounded AI message -> approve -> the forecast improves."""

from __future__ import annotations

import json

from sqlalchemy import func, select

from app.models import CalendarOutbox, Enrollment, TrainingSession
from tests.test_explainer import good_reply
from tests.test_planner_api import seed_clock, use_fake
from tests.test_solver import world  # noqa: F401  (fixture)
from tests.test_strategist import FIVE, r2_replacements, refine


def explainer_reply(messages):
    """Reads the fact sheet the explainer sent and answers with only its facts."""
    return good_reply(json.loads(messages[-1]["content"]))


def course_row(client, course_id):
    return next(c for c in client.get("/api/tracking/courses").json() if c["course_id"] == course_id)


def test_alert_to_approved_plan(client, engine, db, world):  # noqa: F811
    seed_clock(db)
    alert = world["alert"]
    fake = use_fake(client, engine, {
        "strategist": [{"strategies": FIVE}, refine(["Gap first", "Sure bets", "Few changes"], r2_replacements())],
        "explainer": [explainer_reply],
    })
    before = course_row(client, alert.course_id)

    run = client.post("/api/planner/runs", json={"alert_id": alert.id})
    assert run.status_code == 202
    assert client.get(f"/api/planner/runs/{run.json()['id']}").json()["status"] == "done"

    inbox = client.get("/api/alerts").json()["items"]
    assert inbox[0]["id"] == alert.id and inbox[0]["status"] == "plans_ready" and inbox[0]["has_message"]

    view = client.get(f"/api/alerts/{alert.id}/plans").json()
    plans = view["plans"]
    assert 1 <= len(plans) <= 3 and [p["rank"] for p in plans] == list(range(1, len(plans) + 1))
    assert all(p["tag"] and p["headline"] and p["tradeoff"] for p in plans)
    msg = view["message"]
    assert msg["source"] == "llm" and msg["grounding"]["ok"] and msg["llm_call_id"]
    assert [c.task for c in fake.calls] == ["strategist", "strategist", "explainer"]
    # Phase 12: the full strategist and explainer prompts carry no ids, codes, names or nationality
    from app.services.responsible_ai import scan_text, vocabulary
    vocab = vocabulary(db)
    for c in fake.calls:
        assert scan_text("\n".join(m["content"] for m in c.messages), c.task, vocab) == [], c.task

    best = plans[0]
    from app.live.bus import bus
    start = bus.recent[-1]["id"] if bus.recent else 0
    r = client.post(f"/api/alerts/{alert.id}/plans/{best['id']}/approve")
    live = [e for e in bus.recent if e["id"] > start]
    types = [e["type"] for e in live]
    assert "plan_approved" in types and "alert_changed" in types and "calendar_synced" in types
    assert types.index("plan_approved") < types.index("calendar_synced")   # the sync runs after the commit
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["alert_status"] == "approved"

    after = course_row(client, alert.course_id)
    assert after["projected"] > before["projected"]
    assert after["p_hit"] >= before["p_hit"]
    assert after["booked_future"] > before["booked_future"]
    n_new = sum(1 for a in best["actions"] if a["type"] == "add_session")
    assert db.scalar(select(func.count()).select_from(TrainingSession)
                     .where(TrainingSession.source == "plan")) == n_new
    outbox = db.scalars(select(CalendarOutbox)).all()
    assert len(outbox) == out["outbox"] > 0
    # the approval queues the sync as a background task: with no Google credentials it is a dry run
    assert all(o.status == "done" and o.note == "dry_run" and o.payload["event"]["summary"] for o in outbox)
    assert {o.action for o in outbox} <= {"create", "update"}
    assert db.scalar(select(func.count()).select_from(Enrollment).where(Enrollment.status == "booked")) > 0

    view = client.get(f"/api/alerts/{alert.id}/plans").json()
    assert {p["status"] for p in view["plans"]} <= {"approved", "superseded"}
    assert view["approved"]["plan_id"] == best["id"]
    assert client.get(f"/api/alerts/{alert.id}").json()["stale"] is False

    # Phase 12: the run as a timeline, ending with the decision
    run_id = client.get("/api/planner/runs", params={"alert_id": alert.id}).json()[0]["id"]
    t = client.get(f"/api/planner/runs/{run_id}/timeline").json()
    keys = [s["key"] for s in t["steps"]]
    assert keys[:4] == ["alert_opened", "digest", "round1", "solver"] or keys[:3] == ["digest", "round1", "solver"]
    assert "round2" in keys and "ranking" in keys and "explainer" in keys and keys[-1] == "decision"
    assert t["steps"][-1]["summary"].startswith("A trainer approved") and t["tokens_by_task"]["strategist"] > 0
    assert client.get("/api/planner/runs/99999/timeline").status_code == 404
