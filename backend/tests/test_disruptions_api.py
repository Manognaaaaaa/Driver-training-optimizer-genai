"""Disruptions API with a FakeLLMClient router injected (no network)."""

from __future__ import annotations

from datetime import datetime

import pytest
from sqlalchemy import select

from app.models import Trainer, TrainingSession
from app.routers.disruptions import get_llm_call


def event(**kw) -> dict:
    base = {"event_type": "trainer_absent", "trainer_name": None, "room_name": None, "course_name": None,
            "driver_name": None, "start_date": "2026-03-08", "end_date": "2026-03-12", "time_of_day": None,
            "confidence": 0.9, "note": None}
    return {**base, **kw}


@pytest.fixture
def api(client, march, fake_router):
    def use(*replies):
        _, router = fake_router({"parser": list(replies)})
        client.app.dependency_overrides[get_llm_call] = lambda: router.call
    client.use = use
    return client


def test_parse_then_confirm(api, march):
    api.use({"events": [event(trainer_name="Ahmed", note="sick")]})
    r = api.post("/api/disruptions/parse", json={"text": "Ahmed is off sick from next Sunday to Thursday"})
    assert r.status_code == 201, r.text
    v = r.json()
    assert v["status"] == "parsed" and v["events"][0]["entity"]["label"] == "Ahmed Saleh"
    assert v["events"][0]["summary"].startswith("Trainer: Ahmed Saleh, off Sun 8 Mar to Thu 12 Mar")
    assert v["parse"]["prompt_version"] == "disruption_parser_v1"
    c = api.post(f"/api/disruptions/{v['id']}/confirm", json={"choices": []})
    assert c.status_code == 200 and c.json()["status"] == "applied"
    again = api.post(f"/api/disruptions/{v['id']}/confirm", json={"choices": []})
    assert again.status_code == 409 and again.json()["code"] == "not_pending"


def test_needs_confirmation_and_pick(api, march):
    api.use({"events": [event(event_type="driver_absent", driver_name="Ahmed")]})
    v = api.post("/api/disruptions/parse", json={"text": "Ahmed absent next week"}).json()
    assert v["status"] == "needs_confirmation" and len(v["events"][0]["match"]["candidates"]) == 3
    r = api.post(f"/api/disruptions/{v['id']}/confirm", json={"choices": []})
    assert r.status_code == 409 and r.json()["code"] == "unresolved"
    key = v["events"][0]["match"]["candidates"][0]["key"]
    r = api.post(f"/api/disruptions/{v['id']}/confirm", json={"choices": [{"index": 0, "key": key}]})
    assert r.status_code == 200 and r.json()["events"][0]["status"] == "resolved"


def test_failed_parse_and_reject(api):
    api.use("bad", "bad")
    v = api.post("/api/disruptions/parse", json={"text": "???"}).json()
    assert v["status"] == "failed" and "manual form" in v["error"]
    assert api.post(f"/api/disruptions/{v['id']}/reject").json()["status"] == "rejected"


def test_manual_and_validation(api, march):
    t = march.scalars(select(Trainer).where(Trainer.name == "Layla Karim")).one()
    r = api.post("/api/disruptions/manual", json={"event_type": "trainer_absent", "trainer_id": t.id,
                                                  "start_date": "2026-03-08", "end_date": "2026-03-09"})
    assert r.status_code == 201 and r.json()["manual"] and r.json()["status"] == "parsed"
    assert api.post("/api/disruptions/manual", json={"event_type": "trainer_absent"}).status_code == 422
    assert api.post("/api/disruptions/manual", json={"event_type": "trainer_absent", "trainer_id": 99999,
                                                     "start_date": "2026-03-08"}).status_code == 404
    assert api.post("/api/disruptions/manual", json={"event_type": "fire"}).status_code == 422
    assert api.post("/api/disruptions/parse", json={"text": ""}).status_code == 422


def test_list_filters_and_404(api, march):
    s = march.scalars(select(TrainingSession).where(TrainingSession.start > datetime(2026, 3, 8))
                      .order_by(TrainingSession.start)).first()
    api.post("/api/disruptions/manual", json={"event_type": "session_cancelled", "session_id": s.id})
    api.use({"events": [event(event_type="room_closed", room_name="Quoz A")]})
    api.post("/api/disruptions/parse", json={"text": "Quoz A closed"})
    all_ = api.get("/api/disruptions").json()
    assert all_["total"] == 2 and all_["items"][0]["event_type"] == "room_closed"     # newest first
    assert api.get("/api/disruptions?event_type=session_cancelled").json()["total"] == 1
    assert api.get("/api/disruptions?status=applied").json()["total"] == 0
    assert api.get("/api/disruptions?source=simulator").json()["total"] == 0
    assert api.get("/api/disruptions/99999").status_code == 404
    assert api.post("/api/disruptions/99999/confirm", json={}).status_code == 404


def test_simulator_rows_are_listed_readably(api, march, monkeypatch):
    from app.simulator import rules
    from app.simulator.engine import advance
    monkeypatch.setattr(rules, "TRAINER_ABSENT_RATE", 1.0)
    advance(march, 1)
    items = api.get("/api/disruptions?source=simulator").json()["items"]
    assert items and items[0]["status"] == "applied"
    assert items[0]["events"][0]["summary"].startswith("Trainer: ")
