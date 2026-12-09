"""Phase 10 measurement API: the summary maths, the list fields, and the sim advance writing via the LLM."""

from __future__ import annotations

import math
import re

from app.services.reminders import diff_interval
from tests.test_planner_api import use_fake
from tests.test_reminders_service import answer


def test_interval_maths():
    assert diff_interval(5, 10, 3, 10) is not None
    d = diff_interval(80, 100, 70, 100)
    se = math.sqrt(0.8 * 0.2 / 100 + 0.7 * 0.3 / 100)
    assert d["difference"] == 0.1 and abs(d["se"] - round(se, 4)) < 1e-9
    assert abs(d["low"] - (0.1 - 1.959964 * se)) < 1e-4 and abs(d["high"] - (0.1 + 1.959964 * se)) < 1e-4
    assert diff_interval(0, 0, 3, 10) is None and diff_interval(3, 10, 0, 0) is None


def test_empty_summary(client):
    s = client.get("/api/reminders/summary").json()
    assert s["groups"]["treatment"]["count"] == 0 and s["difference"] is None
    assert s["configured_effect"] == 0.08 and s["weeks"] == []
    assert client.get("/api/reminders").json()["total"] == 0


def test_advance_writes_with_the_llm_and_the_api_reports_it(client, engine):
    assert client.post("/api/sim/reset", json={"seed": 42}).status_code == 200
    fake = use_fake(client, engine, {"reminders": [answer] * 50})
    assert client.post("/api/sim/advance", json={"days": 24}).status_code == 200   # to Sun 25 Jan
    assert fake.calls
    s = client.get("/api/reminders/summary").json()
    t, c = s["groups"]["treatment"], s["groups"]["control"]
    assert t["count"] > 0 and c["count"] >= t["count"]
    assert t["finished"] > 0 and c["finished"] > 0 and s["difference"] is not None
    assert s["messages"]["llm"] == t["count"]
    assert len(s["weeks"]) >= 2 and all(w["tokens"] == sum(w["tokens_per_batch"]) for w in s["weeks"])

    page = client.get("/api/reminders", params={"group": "control", "limit": 5}).json()
    assert page["total"] == c["count"] and all(i["text"] is None and i["source"] is None for i in page["items"])
    page = client.get("/api/reminders", params={"group": "treatment", "outcome": "attended"}).json()
    assert page["items"] and all(i["outcome"] == "attended" and i["text"].startswith("Hi ") for i in page["items"])
    item = page["items"][0]
    assert re.fullmatch(r"D\d{4}", item["driver"]["employee_code"]) and item["course"]
    assert not [k for k in item if k.endswith("_id")] and "nationality" not in str(item).lower()
