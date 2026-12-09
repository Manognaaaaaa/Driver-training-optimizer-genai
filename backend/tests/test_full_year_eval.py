"""Phase 13 full-year evaluation script, on a short horizon, without the network."""

from __future__ import annotations

import pytest

from app.config import get_settings
from app.llm.budget import TokenBudget
from app.llm.fake import FakeLLMClient
from scripts import full_year_eval as fye


@pytest.fixture
def tmp_eval(tmp_path, monkeypatch):
    monkeypatch.setattr(fye, "EVAL_DIR", tmp_path)
    return tmp_path


def run(tmp_eval, variant, use_llm=False, providers=None):
    return fye.run_one(42, variant, use_llm, TokenBudget({}), weeks=14, providers=providers,
                       db_path=tmp_eval / f"{variant}.db")


def test_variants_follow_their_rules(tmp_eval):
    a, b, c = (run(tmp_eval, v) for v in "abc")
    assert a.alerts >= 1 and a.approvals == 0 and a.planner_runs == 0
    assert b.planner_runs >= 1 and b.approvals >= 1 and b.plan_validity == 1.0
    assert c.planner_runs >= 1 and c.fallback_runs == c.planner_runs and c.llm is False
    for r in (a, b, c):
        assert r.n_courses == 6 and 0 <= r.courses_hit <= 6 and r.target > 0
        assert {"code", "name", "target", "attended", "hit"} == set(r.courses[0])


def test_llm_runs_go_through_the_router_and_share_the_cache(tmp_eval):
    down = FakeLLMClient(script={}, available=False)        # no provider answers: fallback specs and templates
    d = run(tmp_eval, "d", use_llm=True, providers=[down])
    assert d.llm and d.planner_runs >= 1 and d.fallback_runs == d.planner_runs and d.llm_failed == d.llm_calls
    assert d.reminder_effect is not None and d.reminder_effect["n_treatment"] >= 0
    assert (tmp_eval / "llm_cache.db").exists()


def test_report_pieces(tmp_eval):
    rs = [run(tmp_eval, "a"), run(tmp_eval, "b")]
    table = fye.md_table(fye.summary_rows(rs))
    assert table.startswith("| Variant |") and "No replanning" in table and "Greedy" in table
    svg = fye.svg_chart(rs, 42)
    assert svg.startswith("<svg") and svg.count("stroke-dasharray") >= 6
    assert get_settings().LLM_DEMO_MODE in (True, False)
