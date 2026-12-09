"""The disruption parser with FakeLLMClient only (CLAUDE.md rule 7)."""

from __future__ import annotations

import re
from datetime import date

from sqlalchemy import select

from app.llm.base import LLMError
from app.llm.disruption_parser import FAILED_MESSAGE, calendar_text, parse_text, week_start
from app.llm.schemas import ParsedDisruption
from app.models import Driver, LLMCall, Trainer


def event(**kw) -> dict:
    base = {"event_type": "trainer_absent", "trainer_name": None, "room_name": None, "course_name": None,
            "driver_name": None, "start_date": None, "end_date": None, "time_of_day": None, "confidence": 0.9,
            "note": None}
    return {**base, **kw}


def test_schema_swaps_dates_fills_single_day_and_blanks():
    p = ParsedDisruption.model_validate({"events": [
        event(trainer_name="Ahmed", start_date="2026-03-12", end_date="2026-03-09"),
        event(event_type="room_closed", room_name="", start_date="2026-03-05", end_date=None),
    ]})
    assert (p.events[0].start_date, p.events[0].end_date) == (date(2026, 3, 9), date(2026, 3, 12))
    assert p.events[1].room_name is None and p.events[1].end_date == date(2026, 3, 5)


def test_calendar_weeks_run_sunday_to_saturday():
    assert week_start(date(2026, 3, 1)) == date(2026, 3, 1)      # a Sunday
    assert week_start(date(2026, 3, 7)) == date(2026, 3, 1)      # the Saturday after
    text = calendar_text(date(2026, 3, 4))
    assert text.splitlines()[1].startswith("Next week: Sun 2026-03-08, Mon 2026-03-09")


def test_parse_returns_events_and_logs_the_call(march, fake_router):
    reply = {"events": [event(trainer_name="Ahmed Saleh", start_date="2026-03-08", end_date="2026-03-11",
                              note="sick – flu")]}
    fake, router = fake_router({"parser": [reply]})
    out = parse_text(march, "Ahmed is off sick from next Sunday to Wednesday", router.call)
    assert out.status == "ok" and out.events[0].trainer_name == "Ahmed Saleh"
    assert out.events[0].note == "sick - flu"     # plain punctuation
    assert out.tokens > 0 and out.provider == "fake"
    assert fake.calls[0].task == "parser"
    row = march.scalars(select(LLMCall)).one()
    assert row.task == "parser" and row.prompt_version == "disruption_parser_v1"


def test_prompt_has_today_calendar_and_trainers_but_no_driver_data(march, fake_router):
    fake, router = fake_router({"parser": [{"events": [event(trainer_name="X")]}]})
    parse_text(march, "Layla is off tomorrow", router.call)
    text = "\n".join(m["content"] for m in fake.calls[0].messages)
    assert "Today: Sunday 2026-03-01" in text and "Next week: Sun 2026-03-08" in text
    for name in march.scalars(select(Trainer.name)):
        assert name in text
    drivers = march.scalars(select(Driver)).all()
    assert not any(d.name in text or d.employee_code in text for d in drivers)
    assert "nationality" not in text.lower()
    assert not re.search(r'"\w*_id"', text)


def test_bad_json_twice_fails_with_the_manual_form_message(march, fake_router):
    fake, router = fake_router({"parser": ["not json", "still not json"]})
    out = parse_text(march, "Room A closed", router.call)
    assert out.status == "failed" and FAILED_MESSAGE in out.error and out.events == []


def test_llm_unavailable_fails_cleanly(march, fake_router):
    _, router = fake_router({"parser": [LLMError("unavailable")]}, available=False)
    out = parse_text(march, "Room A closed", router.call)
    assert out.status == "failed" and "manual form" in out.error


def test_long_text_is_cut(march, fake_router):
    fake, router = fake_router({"parser": [{"events": [event(event_type="other")]}]})
    parse_text(march, "x" * 5000, router.call)
    assert fake.calls[0].messages[1]["content"].count("x") <= 1000 + 5
