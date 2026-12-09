"""Phase 10 weekly reminder run on the seed-42 data: selection, the seeded split, writing and the audit log."""

from __future__ import annotations

import json
import random
from datetime import timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.llm.budget import TokenBudget
from app.llm.fake import FakeLLMClient
from app.llm.router import LLMRouter
from app.models import AuditLog, Reminder
from app.services.reminders import find_candidates, run_weekly, split
from app.simulator import rules
from app.simulator.clock import get_sim_now
from app.simulator.engine import advance
from app.simulator.seed import seed_database


def answer(messages):
    """A well-behaved writer: one grounded message per driver it was given."""
    items = json.loads(messages[-1]["content"])
    return {"messages": [{"key": i["key"], "text": f"Hi {i['first_name']}, your {i['course']} session is on "
                                                   f"{i['day']} {i['date']} at {i['time']} in {i['room']}. See you!"}
                         for i in items]}


@pytest.fixture
def seeded(db):
    seed_database(db, 42)
    db.commit()
    return db


@pytest.fixture
def llm(engine):
    fake = FakeLLMClient(script={"reminders": [answer] * 200})
    router = LLMRouter([fake], sessionmaker(bind=engine, expire_on_commit=False),
                       Settings(_env_file=None, LLM_CACHE_ENABLED=False, LLM_DEMO_MODE=False),
                       budget=TokenBudget({}), sleep=lambda s: None)
    return fake, router.call


def test_a_week_with_the_llm(seeded, llm):
    fake, call = llm
    advance(seeded, 10, llm_call=call)                  # to Sun 11 Jan; 3 Jan has no history, so 10 Jan picks
    rows = seeded.scalars(select(Reminder)).all()
    treat = [r for r in rows if r.group == "treatment"]
    control = [r for r in rows if r.group == "control"]
    assert treat and control and len(control) - len(treat) in (0, 1)
    assert all(r.text == "" and r.source is None and r.status == "control" for r in control)
    assert all(r.status == "sent" and r.text.startswith("Hi ") and r.source == "llm" and r.llm_call_id for r in treat)
    assert all(r.predicted_show_up < rules.REMINDER_THRESHOLD for r in rows)
    # the LLM saw exactly the treatment drivers, in batches of at most 10
    sent = [i for c in fake.calls for i in json.loads(c.messages[-1]["content"])]
    assert len(sent) == len(treat)
    assert all(len(json.loads(c.messages[-1]["content"])) <= rules.REMINDER_BATCH_SIZE for c in fake.calls)
    log = seeded.scalars(select(AuditLog).where(AuditLog.action == "reminders_sent")).one()
    assert log.details["treatment"] == len(treat) and log.details["llm_calls"] == len(fake.calls)
    assert log.details["tokens"] == sum(log.details["tokens_per_batch"]) > 0


def test_without_an_llm_templates_are_written(seeded):
    advance(seeded, 10)
    treat = seeded.scalars(select(Reminder).where(Reminder.group == "treatment")).all()
    assert treat and all(r.source == "template" and r.status == "sent" and r.llm_call_id is None for r in treat)


def test_the_split_is_seeded_and_halves(seeded):
    advance(seeded, 9, reminders=False)                 # to Sat 10 Jan, before the Saturday run
    cands = find_candidates(seeded, get_sim_now(seeded) + timedelta(days=1))
    assert len(cands) >= 4
    a = split(cands, random.Random(7))
    b = split(list(reversed(cands)), random.Random(7))
    assert [c.enrollment.id for c in a[0]] == [c.enrollment.id for c in b[0]]
    assert len(a[0]) == len(cands) // 2 and len(a[1]) == len(cands) - len(cands) // 2


def test_nobody_is_reminded_twice(seeded):
    advance(seeded, 10)
    assert seeded.scalar(select(func.count()).select_from(Reminder)) > 0
    n = seeded.scalar(select(func.count()).select_from(Reminder))
    out = run_weekly(seeded, get_sim_now(seeded), 42, None)
    assert out.candidates == 0 and seeded.scalar(select(func.count()).select_from(Reminder)) == n


def test_reminders_off_keeps_the_trial_out(seeded):
    advance(seeded, 10, reminders=False)
    assert seeded.scalar(select(func.count()).select_from(Reminder)) == 0


def test_treatment_gets_the_effect_when_the_session_completes(seeded, monkeypatch):
    """The engine passes the hook's value into show_up_probability: +effect for treatment, 0 for control."""
    from app.simulator import engine
    seen: dict[tuple[int, int], float] = {}
    real = engine.show_up_probability

    def spy(seed, driver_id, shift, start, end, reminder=0.0):
        seen[(driver_id, start.toordinal() * 100 + start.hour)] = reminder
        return real(seed, driver_id, shift, start, end, reminder)

    monkeypatch.setattr(engine, "show_up_probability", spy)
    advance(seeded, 17)
    from app.models import TrainingSession
    rows = seeded.execute(select(Reminder, TrainingSession.start).join(TrainingSession,
                          TrainingSession.id == Reminder.session_id)).all()
    checked = 0
    for r, start in rows:
        key = (r.driver_id, start.toordinal() * 100 + start.hour)
        if key in seen:
            assert seen[key] == (rules.REMINDER_EFFECT if r.group == "treatment" else 0.0)
            checked += 1
    assert checked > 5


def test_an_unavailable_llm_counts_failed_calls_not_calls(seeded, engine):
    fake = FakeLLMClient(script={}, available=False)
    router = LLMRouter([fake], sessionmaker(bind=engine, expire_on_commit=False),
                       Settings(_env_file=None, LLM_CACHE_ENABLED=False, LLM_DEMO_MODE=False),
                       budget=TokenBudget({}), sleep=lambda s: None)
    advance(seeded, 10, llm_call=router.call)
    log = seeded.scalars(select(AuditLog).where(AuditLog.action == "reminders_sent")).one()
    assert log.details["llm_calls"] == 0 and log.details["failed_calls"] > 0 and log.details["tokens"] == 0
    treat = seeded.scalars(select(Reminder).where(Reminder.group == "treatment")).all()
    assert treat and all(r.source == "template" and r.status == "sent" for r in treat)
