"""The strategist agent with FakeLLMClient only (CLAUDE.md rule 7), on the small hand-built world of
test_solver: Defensive Driving, target 100, 26 drivers left, now Sun 1 Mar 2026 08:00."""

from __future__ import annotations

import copy
import json
import re

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.llm.base import LLMError
from app.llm.budget import TokenBudget
from app.llm.fake import FakeLLMClient
from app.llm.router import LLMRouter
from app.llm.strategist import execute_run, run_planner
from app.models import Alert, AuditLog, Driver, LLMCall, PlannerRun, SimState, Trainer, TrainingSession
from app.models import Plan as PlanRow
from app.models import StrategySpec as SpecRow
from app.schemas.plan import Plan
from app.services.constraints import check_plan
from tests.test_solver import NOW, world  # noqa: F401  (fixture)


def spec(name, levers, main="gap_closed", new=2, moves=0, share=1.0, shift="any", priority=None):
    w = {"gap_closed": 0.1, "p_hit": 0.1, "changes": 0.1, "trainer_load": 0.1, "fairness": 0.1}
    w[main] = 0.8
    return {"name": name, "levers": levers, "priority": priority or [], "target_shift": shift, "weights": w,
            "caps": {"max_new_sessions": new, "max_moves_per_driver": moves, "max_group_share": share},
            "rationale": f"{name} focus."}


FIVE = [
    spec("Gap first", ["add_sessions", "fill_free_seats", "move_to_fitting_shift_slot"], "gap_closed", 4, 1),
    spec("Sure bets", ["add_sessions", "prefer_high_show_up"], "p_hit", 2),
    spec("Few changes", ["fill_free_seats", "add_sessions"], "changes", 1),
    spec("Light trainers", ["add_sessions", "larger_sessions"], "trainer_load", 1),
    spec("Fair spread", ["add_sessions", "use_evening_slots"], "fairness", 2, share=0.5,
         priority=["spread_shifts"]),
]


def refine(keep, replace):
    return {"keep": keep, "replace": replace}


def r2_replacements():
    a = spec("Evening push", ["add_sessions", "use_evening_slots", "larger_sessions"], "gap_closed", 3)
    a.update(replaces="Light trainers", reason="Bigger evening rooms reach more drivers.")
    b = spec("Night focus", ["add_sessions"], "p_hit", 2, shift="night")
    b.update(replaces="Fair spread", reason="Night drivers are the largest unplaced group.")
    return [a, b]


@pytest.fixture
def planner(db, engine, world):  # noqa: F811
    db.add(SimState(id=1, now=NOW, started_at=NOW, seed=1))
    db.commit()

    def make(script, available=True):
        fake = FakeLLMClient(script=script, available=available)
        router = LLMRouter([fake], sessionmaker(bind=engine, expire_on_commit=False),
                           Settings(_env_file=None, LLM_CACHE_ENABLED=True, LLM_DEMO_MODE=False),
                           budget=TokenBudget({}), sleep=lambda s: None)
        return fake, router

    def start(script, available=True):
        fake, router = make(script, available)
        alert = world["alert"]
        alert.status = "planning"
        run = PlannerRun(alert_id=alert.id, status="queued")
        db.add(run)
        db.commit()
        run_planner(db, run.id, router.call)
        db.refresh(alert)
        return fake, run, alert

    return {"start": start, "make": make, "world": world}


def strategist_calls(fake):
    """Calls the strategist made (the Phase 9 explainer also calls the LLM at the end of a run)."""
    return [c for c in fake.calls if c.task == "strategist"]


def specs_of(db, run, round_no=None):
    q = select(SpecRow).where(SpecRow.run_id == run.id).order_by(SpecRow.round, SpecRow.index)
    rows = db.scalars(q).all()
    return [s for s in rows if round_no is None or s.round == round_no]


def plans_of(db, run):
    return db.scalars(select(PlanRow).where(PlanRow.run_id == run.id).order_by(PlanRow.id)).all()


def test_happy_path_two_rounds(db, planner):
    fake, run, alert = planner["start"]({"strategist": [
        {"strategies": FIVE},
        refine(["Gap first", "Sure bets", "Few changes"], r2_replacements()),
    ]})
    assert run.status == "done" and run.n_rounds == 2
    assert len(strategist_calls(fake)) == 2 and run.details["llm_calls"] == 2
    r1, r2 = specs_of(db, run, 1), specs_of(db, run, 2)
    assert len(r1) == 5 and len(r2) == 2
    assert {s.spec["name"]: s.status for s in r1} == {
        "Gap first": "kept", "Sure bets": "kept", "Few changes": "kept",
        "Light trainers": "replaced", "Fair spread": "replaced"}
    assert all(s.status == "active" and s.note for s in r2)
    plans = plans_of(db, run)
    assert len(plans) == 5 + 1 + 2                      # round 1, greedy, round 2
    assert sum(p.source == "greedy" for p in plans) == 1
    superseded = {p.spec_id for p in plans if p.status == "superseded"}
    assert {s.id for s in r1 if s.status == "replaced"} <= superseded    # refine, then ranking (Phase 9)
    assert all((p.status == "proposed") == (p.rank is not None) for p in plans)
    proposed_valid = [p for p in plans if p.status == "proposed" and p.is_valid]
    assert run.n_plans_valid >= len(proposed_valid) >= 1        # valid before ranking; picks after
    assert len(proposed_valid) <= 3
    assert sorted(p.rank for p in proposed_valid) == list(range(1, len(proposed_valid) + 1))
    msg = alert.details["message"]                      # no explainer reply scripted: the template is used
    assert msg["source"] == "template" and msg["plans"] and run.details["explainer"]["source"] == "template"
    assert run.details["ranking"]["picked"] and run.details["progress"]["stage"] == "done"
    assert alert.status == "plans_ready"
    assert run.total_tokens == sum(t["tokens"] for t in run.details["rounds"]) > 0
    assert run.n_specs == 7 and run.duration_ms is not None
    rounds = run.details["rounds"]
    assert rounds[0]["source"] == "llm" and rounds[0]["llm_call_ids"]
    assert [x["name"] for x in rounds[1]["replacements"]] == ["Evening push", "Night focus"]
    calls = db.scalars(select(LLMCall).where(LLMCall.related_type == "planner_run",
                                             LLMCall.related_id == run.id)).all()
    assert len(calls) == 2 and {c.prompt_version for c in calls} == {"strategist_v2", "strategist_refine_v2"}


def test_invalid_spec_dropped_and_near_duplicate_flagged(db, planner):
    bad = spec("Teleport", ["teleport_drivers"])
    twin = copy.deepcopy(FIVE[0])
    twin["name"] = "Gap first again"
    twin["weights"]["gap_closed"] = 0.75                 # same levers, weights within L1 0.15
    fake, run, alert = planner["start"]({"strategist": [
        {"strategies": [FIVE[0], bad, twin, FIVE[1], FIVE[2]]},
        refine(["Gap first", "Sure bets", "Few changes"], []),
    ]})
    rows = specs_of(db, run, 1)
    by = {s.spec["name"]: s for s in rows}
    assert by["Teleport"].is_valid is False and by["Teleport"].status == "invalid" and "levers" in by["Teleport"].note
    assert by["Gap first again"].is_duplicate and by["Gap first again"].status == "duplicate"
    solved_specs = {p.spec_id for p in plans_of(db, run) if p.source == "solver"}
    assert solved_specs == {by["Gap first"].id, by["Sure bets"].id, by["Few changes"].id}
    r1 = run.details["rounds"][0]
    assert r1["invalid"] == 1 and r1["duplicates"] == 1 and r1["solved"] == 3


def test_llm_unavailable_uses_fallback_specs(db, planner):
    fake, run, alert = planner["start"]({"strategist": []}, available=False)
    rows = specs_of(db, run)
    assert rows and all(s.source == "fallback" for s in rows)
    assert run.n_rounds == 1 and fake.calls == []
    assert run.details["rounds"][0]["fallback"] is True and "error" in run.details["rounds"][0]
    assert any(p.is_valid for p in plans_of(db, run))
    assert alert.status == "plans_ready"
    actors = {a.action: a.actor for a in db.scalars(select(AuditLog))}
    assert actors["strategies_generated"] == "system"


def test_round_two_failure_keeps_round_one(db, planner):
    fake, run, alert = planner["start"]({"strategist": [{"strategies": FIVE}, "not json", "still not json"]})
    assert run.n_rounds == 2 and len(strategist_calls(fake)) == 3      # round 2 plus its one repair attempt
    assert specs_of(db, run, 2) == []
    assert all(s.status == "active" for s in specs_of(db, run, 1))
    valid = [p for p in plans_of(db, run) if p.is_valid]
    assert all((p.status == "proposed") == (p.rank is not None) for p in valid)   # only ranking superseded any
    r2 = run.details["rounds"][1]
    assert r2["kept_round1"] is True and "error" in r2
    assert alert.status == "plans_ready"


def test_prompts_hold_no_names_ids_or_nationality(db, planner):
    fake, run, _ = planner["start"]({"strategist": [{"strategies": FIVE},
                                                    refine(["Gap first"], r2_replacements())]})
    names = [n for (n,) in db.execute(select(Driver.name))]
    codes = [c for (c,) in db.execute(select(Driver.employee_code))]
    for call in fake.calls:
        for m in call.messages:
            text = m["content"]
            assert "nationality" not in text.lower()
            assert not any(n in text for n in names) and not any(c in text for c in codes)
            if m["role"] == "user":
                data = json.loads(text)
                keys = re.findall(r'"([A-Za-z_]+)":', json.dumps(data))
                assert not [k for k in keys if k == "id" or k.endswith("_id") or k.endswith("_ids")]


def test_every_stored_valid_plan_passes_the_checker_again(db, planner):
    fake, run, alert = planner["start"]({"strategist": [{"strategies": FIVE},
                                                        refine(["Gap first", "Sure bets"], r2_replacements())]})
    plans = plans_of(db, run)
    assert any(p.is_valid for p in plans)
    for p in plans:
        if p.is_valid:
            plan = Plan(course_id=alert.course_id, alert_id=alert.id, actions=p.actions)
            assert check_plan(db, plan, NOW).is_valid
        else:
            assert p.actions == [] or p.violations


def test_no_valid_plans_when_nothing_can_be_scheduled(db, planner):
    w = planner["world"]
    for t in db.scalars(select(Trainer)):
        t.is_active = False                               # no new sessions
    db.get(TrainingSession, w["s14"]).capacity = 2        # S14 is full
    booked = {w["drivers"][k] for k in ("day1", "day2", "day3", "day4", "day5")}
    for d in db.scalars(select(Driver)):
        d.is_active = d.id in booked                      # nobody left to enroll; S09 (09:00) fits no one
    db.commit()
    fake, run, alert = planner["start"]({"strategist": [{"strategies": FIVE}, refine(["Gap first"], [])]})
    assert not any(p.is_valid for p in plans_of(db, run))
    assert alert.status == "no_valid_plans"
    reason = run.details["outcome"]["reason"]
    assert reason and alert.details["no_valid_plans_reason"] == reason


def test_audit_trail(db, planner):
    planner["start"]({"strategist": [{"strategies": FIVE}, refine(["Gap first"], r2_replacements())]})
    rows = db.scalars(select(AuditLog).order_by(AuditLog.id)).all()
    got = [(a.action, a.actor) for a in rows]
    for want in [("planner_run_started", "system"), ("strategies_generated", "agent"), ("plans_solved", "system"),
                 ("strategies_refined", "agent"), ("planner_run_finished", "system"),
                 ("alert_status_changed", "system")]:
        assert want in got
    assert all(a.sim_time == NOW for a in rows)


def test_execute_run_failure_releases_the_alert(db, engine, planner):
    alert = planner["world"]["alert"]
    alert.status = "planning"
    run = PlannerRun(alert_id=alert.id, status="queued")
    db.add(run)
    db.commit()

    def broken(_request):
        raise RuntimeError("boom")

    execute_run(sessionmaker(bind=engine, expire_on_commit=False), run.id, broken)
    db.expire_all()
    assert db.get(PlannerRun, run.id).status == "failed" and "boom" in db.get(PlannerRun, run.id).error
    assert db.get(Alert, alert.id).status == "open"


def test_llm_error_kinds_do_not_break_the_run(db, planner):
    fake, run, alert = planner["start"]({"strategist": [LLMError("http_error", "down"), LLMError("http_error", "down")]})
    assert all(s.source == "fallback" for s in specs_of(db, run)) and alert.status == "plans_ready"


def test_spec_text_is_cleaned_to_plain_punctuation(db, planner):
    odd = [dict(s) for s in FIVE]
    odd[0] = dict(odd[0], name="Shift‑fit “moves”", rationale="Fit‑first — then add.")
    fake, run, _ = planner["start"]({"strategist": [{"strategies": odd}, refine(["Shift-fit \"moves\""], [])]})
    first = specs_of(db, run, 1)[0]
    assert first.spec["name"] == 'Shift-fit "moves"' and first.spec["rationale"] == "Fit-first - then add."
    assert first.status == "kept"
