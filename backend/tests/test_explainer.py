"""Phase 9 explainer: fact sheet, grounding check, retry, and the template fallback (FakeLLMClient only)."""

from __future__ import annotations

import json

import pytest
from sqlalchemy import select

from app.llm.base import LLMError
from app.llm.explainer import (build_fact_sheet, build_vocabulary, check_grounding, explain, explain_alert,
                               ranked_plans, template_message)
from app.llm.schemas import ExplainerReply
from app.models import AuditLog, LLMCall
from app.services.common import sim_now
from app.services.ranking import rank_run
from tests.test_solver import world  # noqa: F401  (fixture)
from tests.test_strategist import planner  # noqa: F401  (fixture)


@pytest.fixture
def ranked(db, planner):  # noqa: F811
    """A finished run on the shared world, with its plans ranked (built-in strategies, no LLM)."""
    _, run, alert = planner["start"]({}, available=False)
    rank_run(db, run)
    db.commit()
    plans = ranked_plans(db, run.id)
    assert plans, "the world should give at least one ranked plan"
    sheet = build_fact_sheet(db, alert, plans, sim_now(db))
    return {"run": run, "alert": alert, "plans": plans, "sheet": sheet, "make": planner["make"]}


def good_reply(sheet) -> dict:
    plans = []
    for p in sheet["plans"]:
        who = f" with {p['new_sessions'][0]['trainer']}" if p["new_sessions"] else ""
        plans.append({"plan_rank": p["plan_rank"],
                      "headline": f"Book {p['enrolls']} drivers{who}",
                      "tradeoff": f"Chance rises to {p['p_hit_after_pct']}% with {p['changes']} changes."})
    return {"title": f"{sheet['course']} may miss its target",
            "summary": (f"{sheet['course']} has {sheet['attended']} of {sheet['target']} completions, "
                        f"a {sheet['p_hit_before_pct']}% chance of hitting the target."),
            "bullets": sheet["reasons"][:2], "plans": plans}


def test_fact_sheet_has_counts_and_trainer_names_but_no_ids_or_driver_names(ranked, db):
    sheet = ranked["sheet"]
    assert sheet["course"] == "Defensive Driving" and sheet["target"] == 100
    assert [p["plan_rank"] for p in sheet["plans"]] == list(range(1, len(sheet["plans"]) + 1))
    text = json.dumps(sheet)
    assert "driver_id" not in text and "session_ref" not in text and "trainer_id" not in text
    assert "day 1" not in text and "nationality" not in text
    for p in sheet["plans"]:
        for s in p["new_sessions"]:
            assert s["trainer"] in ("Trainer One", "Trainer Two")


def test_good_reply_is_grounded_including_rounding_and_percent(ranked, db):
    sheet = ranked["sheet"]
    data = good_reply(sheet)
    data["summary"] += f" Forecast about {sheet['forecast']}."
    vocab = build_vocabulary(db, sheet)
    assert check_grounding(ExplainerReply.model_validate(data), sheet, vocab) == []


def test_wrong_number_is_caught(ranked, db):
    sheet = ranked["sheet"]
    data = good_reply(sheet)
    data["summary"] = f"{sheet['course']} needs 9999 more completions."
    problems = check_grounding(ExplainerReply.model_validate(data), sheet, build_vocabulary(db, sheet))
    assert any("9999" in p for p in problems)


def test_unknown_and_out_of_sheet_names_are_caught(ranked, db):
    sheet = ranked["sheet"]
    data = good_reply(sheet)
    data["bullets"] = ["Ravi Kumar can cover the extra class."]
    problems = check_grounding(ExplainerReply.model_validate(data), sheet, build_vocabulary(db, sheet))
    assert any("Ravi Kumar" in p for p in problems)
    # a real driver from the database is never in the sheet
    data["bullets"] = ["Ask day 3 to come in."]
    problems = check_grounding(ExplainerReply.model_validate(data), sheet, build_vocabulary(db, sheet))
    assert any("day 3" in p for p in problems)


def test_bad_plan_rank_is_caught(ranked, db):
    sheet = ranked["sheet"]
    data = good_reply(sheet)
    missing = max(p["plan_rank"] for p in sheet["plans"]) + 1
    if missing > 3:
        data["plans"] = data["plans"][:-1]           # drop one instead: a ranked plan without an entry
    else:
        data["plans"].append({"plan_rank": missing, "headline": "Something else", "tradeoff": "Nothing to say."})
    problems = check_grounding(ExplainerReply.model_validate(data), sheet, build_vocabulary(db, sheet))
    assert any("plan_rank" in p for p in problems)


def test_template_is_always_grounded(ranked, db):
    sheet = ranked["sheet"]
    msg = template_message(sheet)
    assert check_grounding(msg, sheet, build_vocabulary(db, sheet)) == []
    assert len(msg.title) <= 80 and len(msg.summary) <= 300


def test_llm_message_stored_on_alert_with_call_id(ranked, db):
    fake, router = ranked["make"]({"explainer": [good_reply(ranked["sheet"])]})
    out = explain_alert(db, ranked["alert"], ranked["run"].id, router.call, sim_now(db))
    db.commit()
    msg = ranked["alert"].details["message"]
    assert msg["source"] == "llm" and msg["grounding"]["ok"] and msg["grounding"]["attempts"] == 1
    call = db.get(LLMCall, msg["llm_call_id"])
    assert call.task == "explainer" and call.related_type == "alert" and call.prompt_version == "explainer_v1"
    assert out.tokens > 0 and len(fake.calls) == 1
    assert "day 1" not in fake.calls[0].messages[1]["content"]
    last = db.scalars(select(AuditLog).where(AuditLog.action == "alert_explained").order_by(AuditLog.id.desc())).first()
    assert last.actor == "agent"


def test_one_retry_fixes_the_message(ranked, db):
    bad = good_reply(ranked["sheet"])
    bad["title"] = "Course needs 4242 completions"
    fake, router = ranked["make"]({"explainer": [bad, good_reply(ranked["sheet"])]})
    out = explain(db, ranked["alert"], ranked["plans"], router.call, sim_now(db))
    assert out.message["source"] == "llm" and out.attempts == 2
    assert "4242" in fake.calls[1].messages[-1]["content"]          # the problem list was sent back


def test_template_after_a_second_failure(ranked, db):
    bad = good_reply(ranked["sheet"])
    bad["bullets"] = ["Ravi Kumar will teach 777 drivers."]
    fake, router = ranked["make"]({"explainer": [bad, bad]})
    out = explain(db, ranked["alert"], ranked["plans"], router.call, sim_now(db))
    assert out.message["source"] == "template" and out.attempts == 2
    assert not out.message["grounding"]["ok"] and len(out.message["grounding"]["problems"]) == 2
    assert out.message["title"] == template_message(ranked["sheet"]).title


def test_template_when_the_llm_is_unavailable(ranked, db):
    fake, router = ranked["make"]({"explainer": [LLMError("http_error"), LLMError("http_error")]})
    out = explain(db, ranked["alert"], ranked["plans"], router.call, sim_now(db))
    assert out.message["source"] == "template" and out.message["grounding"]["error"]
