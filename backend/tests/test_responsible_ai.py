"""Phase 12 Responsible AI: the leakage scan, prompt templates, and the metrics endpoint."""

from __future__ import annotations

import pytest

from app.routers.disruptions import get_llm_call as parser_call
from app.routers.planner import get_llm_call
from app.services.responsible_ai import (
    TARGETS, Vocabulary, scan_stored_prompts, scan_templates, scan_text, status_of, vocabulary,
)
from tests.test_reminders_service import answer
from tests.test_disruptions_api import event

VOCAB = Vocabulary(("indian", "nepali"), ("Ravi Kumar",), ("Omar Haddad",))


def test_scan_finds_each_kind_of_leak():
    assert scan_text("Pool: 40 day-shift drivers, gap 12", "strategist", VOCAB) == []
    assert scan_text("most are Indian drivers", "strategist", VOCAB) == ["nationality: indian"]
    assert scan_text("driver D0123 is short", "explainer", VOCAB) == ["employee code"]
    assert scan_text('{"driver_id": 4, "gap": 2}', "strategist", VOCAB) == ["id field"]
    assert scan_text('{"key": 0, "first_name": "Ravi"}', "reminders", VOCAB) == []
    assert scan_text("Hi Ravi Kumar", "reminders", VOCAB) == ["driver full name"]
    assert scan_text("Ravi Kumar is sick today", "parser", VOCAB) == []          # the trainer's own words
    assert scan_text("Omar Haddad runs it", "strategist", VOCAB) == ["trainer name"]
    assert scan_text("Omar Haddad runs it", "explainer", VOCAB) == []


def test_no_prompt_template_names_a_nationality_or_code(db):
    assert scan_templates(vocabulary(db)) == {}


def test_status_against_targets():
    assert status_of("prompt_leaks", 0) == "green" and status_of("prompt_leaks", 1) == "red"
    assert status_of("spec_validity", 0.97) == "green" and status_of("spec_validity", 0.85) == "amber"
    assert status_of("spec_validity", 0.5) == "red" and status_of("spec_validity", None) == "no_data"


def test_metrics_shape_on_an_empty_database(client):
    assert client.post("/api/sim/reset", json={"seed": 42}).status_code == 200
    r = client.get("/api/responsible-ai/metrics")
    assert r.status_code == 200
    d = r.json()
    keys = [m["key"] for g in d["groups"] for m in g["metrics"]]
    assert set(keys) == set(TARGETS) and len(keys) == len(TARGETS)
    for g in d["groups"]:
        assert g["title"]
        for m in g["metrics"]:
            assert {"label", "value", "n", "target", "status", "unit"} <= set(m)
            assert m["status"] in ("green", "amber", "red", "no_data")
    assert sum(d["status_counts"].values()) == len(TARGETS)
    by = {m["key"]: m for g in d["groups"] for m in g["metrics"]}
    assert by["spec_validity"]["status"] == "no_data" and by["prompt_leaks"]["value"] == 0


@pytest.fixture
def fake_everywhere(client, fake_router):
    fake, router = fake_router({"reminders": [answer] * 50,
                                "parser": [{"events": [event(trainer_name="Ahmed", note="sick")]}]})
    client.app.dependency_overrides[get_llm_call] = lambda: router.call
    client.app.dependency_overrides[parser_call] = lambda: router.call
    return fake


def test_full_prompts_and_previews_never_leak(client, db, fake_everywhere):
    """Reminders and the parser run through the fake LLM; every full prompt and stored preview is scanned."""
    client.post("/api/sim/reset", json={"seed": 42})
    assert client.post("/api/sim/advance", json={"days": 24}).status_code == 200
    assert client.post("/api/disruptions/parse", json={"text": "Ahmed is off sick from next Sunday to Thursday"}
                       ).status_code == 201
    vocab = vocabulary(db)
    assert {c.task for c in fake_everywhere.calls} >= {"reminders", "parser"}
    for c in fake_everywhere.calls:
        text = "\n".join(m["content"] for m in c.messages)
        issues = scan_text(text, c.task, vocab)
        assert not [i for i in issues if i.startswith("nationality")], (c.task, issues)
        assert issues == [], (c.task, issues)
    stored = scan_stored_prompts(db, vocab)
    assert stored["scanned"] > 0 and stored["leaks"] == []
