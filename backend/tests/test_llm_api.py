from datetime import datetime, timedelta

import httpx

from app.llm.providers import OpenAICompatibleProvider
from app.models import LLMCall
from app.routers.llm import get_providers

SECRET = "gsk_should_never_be_returned"


def test_usage_groups_today_and_all_time(client, db):
    now = datetime.now()
    common = dict(prompt_version="smoke_v1")
    db.add_all([
        LLMCall(task="smoke", provider="groq", model="m", input_tokens=10, output_tokens=5, latency_ms=100, created_at=now, **common),
        LLMCall(task="smoke", provider="groq", model="m", status="invalid_json", input_tokens=4, output_tokens=1, latency_ms=300, created_at=now, **common),
        LLMCall(task="smoke", provider="cache", model="m", cache_hit=True, latency_ms=2, created_at=now, **common),
        LLMCall(task="smoke", provider="groq", model="m", input_tokens=1000, output_tokens=0, latency_ms=50, created_at=now - timedelta(days=3), **common),
    ])
    db.commit()

    body = client.get("/api/llm/usage").json()

    today = {(r["provider"], r["model"]): r for r in body["today"]}
    assert today[("groq", "m")] == {
        "task": "smoke", "provider": "groq", "model": "m", "calls": 2, "input_tokens": 14, "output_tokens": 6,
        "total_tokens": 20, "cache_hits": 0, "failures": 1, "avg_latency_ms": 200,
    }
    assert today[("cache", "m")]["cache_hits"] == 1
    all_time = {(r["provider"], r["model"]): r for r in body["all_time"]}
    assert all_time[("groq", "m")]["calls"] == 3


def test_usage_empty(client):
    assert client.get("/api/llm/usage").json() == {"today": [], "all_time": []}


def test_providers_reports_status_without_secrets(client):
    up = OpenAICompatibleProvider(
        "groq", "https://groq.test/v1", SECRET, {"parser": "small"}, "small",
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"data": []})),
    )
    unconfigured = OpenAICompatibleProvider("gemini", "https://gemini.test", "", {}, "flash")
    client.app.dependency_overrides[get_providers] = lambda: [up, unconfigured]

    resp = client.get("/api/llm/providers")

    assert resp.json() == [
        {"name": "groq", "configured": True, "reachable": True, "models": ["small"]},
        {"name": "gemini", "configured": False, "reachable": False, "models": ["flash"]},
    ]
    assert SECRET not in resp.text and "groq.test" not in resp.text
