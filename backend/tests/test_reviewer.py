"""Phase 12 optional reviewer agent, with FakeLLMClient only (no network)."""

from __future__ import annotations

import json

import pytest
from sqlalchemy import select

from app.llm import reviewer
from app.models import AuditLog
from app.services.responsible_ai import scan_text, vocabulary
from tests.test_solver import world  # noqa: F401  (fixture)
from tests.test_strategist import FIVE, planner, r2_replacements, refine  # noqa: F401  (fixture)

FLAG = {"plan_rank": 1, "issue": "Most of the bookings fall on day-shift drivers.", "severity": "medium"}
NOTE = "Spread the bookings across shifts; all three plans load the day shift."


def script(review):
    s = {"strategist": [{"strategies": FIVE}, refine(["Gap first", "Sure bets", "Few changes"], r2_replacements())]}
    if review is not None:
        s["reviewer"] = review if isinstance(review, list) else [review]
    return s


@pytest.fixture
def on(monkeypatch):
    monkeypatch.setattr(reviewer, "enabled", lambda: True)


def refine_call(fake):
    return [c for c in fake.calls if c.task == "strategist"][1]


def test_send_back_puts_the_note_into_round_two(db, planner, on):
    fake, run, alert = planner["start"](script({"flags": [FLAG], "send_back": True, "note": NOTE}))
    assert [c.task for c in fake.calls][:3] == ["strategist", "reviewer", "strategist"]
    r2 = refine_call(fake)
    user = json.loads(r2.messages[-1]["content"])
    assert user["reviewer_note"] == NOTE and "reviewer_note" in r2.messages[0]["content"]
    assert run.details["rounds"][1]["prompt_version"] == "strategist_refine_v3"
    rec = run.details["reviewer"]
    assert rec["ok"] and rec["send_back"] and rec["flags"] == [FLAG] and len(rec["provisional"]) >= 1
    final = [p["plan_id"] for p in run.details["ranking"]["picked"]]
    assert rec["final"] == final
    assert rec["changed_outcome"] == ([p["plan_id"] for p in rec["provisional"]] != final)
    actions = [a for (a,) in db.execute(select(AuditLog.action).where(AuditLog.entity_id == run.id))]
    assert "reviewer_done" in actions and "reviewer_outcome" in actions
    assert run.status == "done" and alert.status == "plans_ready"
    assert run.details["llm_calls"] == 2              # strategist totals stay the strategist's


def test_no_send_back_records_flags_only(db, planner, on):
    fake, run, _ = planner["start"](script({"flags": [FLAG], "send_back": False, "note": ""}))
    user = json.loads(refine_call(fake).messages[-1]["content"])
    assert "reviewer_note" not in user and run.details["rounds"][1]["prompt_version"] == "strategist_refine_v2"
    rec = run.details["reviewer"]
    assert rec["flags"] == [FLAG] and rec["send_back"] is False and "changed_outcome" in rec


def test_send_back_without_a_note_is_not_a_send_back(db, planner, on):
    _, run, _ = planner["start"](script({"flags": [], "send_back": True, "note": "  "}))
    assert run.details["reviewer"]["send_back"] is False
    assert run.details["rounds"][1]["prompt_version"] == "strategist_refine_v2"


def test_disabled_by_default_makes_no_call(db, planner):
    assert reviewer.enabled() is False
    fake, run, _ = planner["start"](script({"flags": [], "send_back": False, "note": ""}))
    assert "reviewer" not in {c.task for c in fake.calls} and "reviewer" not in run.details


def test_reviewer_failure_leaves_the_run_unchanged(db, planner, on):
    bad = {"flags": [{"plan_rank": 9, "issue": "", "severity": "huge"}], "send_back": "maybe"}
    fake, run, alert = planner["start"](script([bad] * 5))       # never a valid reply: the call fails
    rec = run.details["reviewer"]
    assert rec["ok"] is False and rec["send_back"] is False
    assert run.details["rounds"][1]["prompt_version"] == "strategist_refine_v2" and alert.status == "plans_ready"


def test_reviewer_prompt_has_no_ids_names_or_nationality(db, planner, on):
    fake, _, _ = planner["start"](script({"flags": [], "send_back": False, "note": ""}))
    call = next(c for c in fake.calls if c.task == "reviewer")
    text = "\n".join(m["content"] for m in call.messages)
    assert "nationality" not in text.lower()
    assert scan_text(text, "reviewer", vocabulary(db)) == []
    sheet = json.loads(call.messages[-1]["content"])
    assert {"situation", "plans"} <= set(sheet) and all("shift" in p and "depot" in p for p in sheet["plans"])


def test_changed_outcome():
    rec = {"provisional": [{"plan_id": 4}, {"plan_id": 7}]}
    assert reviewer.changed_outcome(rec, [4, 7]) is False and reviewer.changed_outcome(rec, [4, 9]) is True
