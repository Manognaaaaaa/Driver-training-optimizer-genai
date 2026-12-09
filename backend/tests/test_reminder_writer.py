"""Phase 10 reminder writer: grounding, key mapping, template fallback and prompt privacy (FakeLLMClient only)."""

from __future__ import annotations

import json
import re
from datetime import datetime

import pytest
from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.llm.base import LLMError
from app.llm.budget import TokenBudget
from app.llm.fake import FakeLLMClient
from app.llm.reminders import ReminderInput, check_message, template, write_batch
from app.llm.router import LLMRouter


def inp(key=0, first="Sara", course="First Aid", start=datetime(2026, 3, 15, 14), night=False, absence=None):
    day, date, time = ReminderInput.when(start)
    return ReminderInput(key=key, first_name=first, course=course, day=day, date=date, time=time,
                         room="Al Quoz Room A", depot="Al Quoz", shift="night" if night else "day",
                         coming_off_night_shift=night, past_absence=absence)


def good(i: ReminderInput) -> str:
    return f"Hi {i.first_name}, your {i.course} session is on {i.day} {i.date} at {i.time} in {i.room}. See you!"


@pytest.fixture
def router(engine):
    def make(script, available=True):
        fake = FakeLLMClient(script=script, available=available)
        r = LLMRouter([fake], sessionmaker(bind=engine, expire_on_commit=False),
                      Settings(_env_file=None, LLM_CACHE_ENABLED=False, LLM_DEMO_MODE=False),
                      budget=TokenBudget({}), sleep=lambda s: None)
        return fake, r.call
    return make


def test_inputs_format_the_session_time():
    i = inp()
    assert (i.day, i.date, i.time) == ("Sunday", "15 March", "14:00")


def test_grounding_catches_a_wrong_time_date_course_and_length():
    i = inp()
    assert check_message(good(i), i) == []
    assert any("time" in p for p in check_message(good(i).replace("14:00", "15:00"), i))
    assert any("other times" in p for p in check_message(good(i) + " Doors open 13:30.", i))
    assert any("date" in p for p in check_message(good(i).replace("15 March", "16 March"), i))
    assert any("course" in p for p in check_message(good(i).replace("First Aid", "training"), i))
    assert any("words" in p for p in check_message(good(i) + " really" * 60, i))
    assert any("pressure" in p for p in check_message(good(i) + " Missing it goes on your review.", i))


def test_template_always_passes():
    for i in (inp(), inp(night=True), inp(start=datetime(2026, 3, 16, 9))):
        assert check_message(template(i), i) == []
    assert "rest" in template(inp(night=True))


def test_batch_keys_map_back_even_when_shuffled_partial_or_repeated(router):
    batch = [inp(k, first=f"Name{k}") for k in range(4)]
    reply = {"messages": [
        {"key": 2, "text": good(batch[2])},
        {"key": 0, "text": good(batch[0])},
        {"key": 3, "text": good(batch[3])}, {"key": 3, "text": good(batch[3])},   # repeated: not trusted
        {"key": 9, "text": "Hi stranger"},                                        # unknown key: ignored
    ]}                                                                            # key 1 missing
    fake, call = router({"reminders": [reply]})
    out = write_batch(batch, call, related_id=1)
    assert [m.key for m in out.messages] == [0, 1, 2, 3]
    assert [m.source for m in out.messages] == ["llm", "template", "llm", "template"]
    assert out.messages[0].text.startswith("Hi Name0") and out.messages[2].text.startswith("Hi Name2")
    assert "Name1" in out.messages[1].text and out.tokens > 0


def test_a_wrong_time_falls_back_to_the_template(router):
    i = inp()
    fake, call = router({"reminders": [{"messages": [{"key": 0, "text": good(i).replace("14:00", "16:00")}]}]})
    m = write_batch([i], call).messages[0]
    assert m.source == "template" and "14:00" in m.text and m.problems


def test_llm_unavailable_or_no_llm_gives_templates(router):
    fake, call = router({"reminders": [LLMError("http_error"), LLMError("http_error")]})
    out = write_batch([inp(0), inp(1, first="Omar")], call)
    assert {m.source for m in out.messages} == {"template"} and out.error
    out = write_batch([inp(0)], None)
    assert out.messages[0].source == "template" and not out.llm_called


def test_prompt_has_no_ids_codes_or_nationality(router):
    batch = [inp(0, absence="transport", night=True)]
    fake, call = router({"reminders": [{"messages": [{"key": 0, "text": good(batch[0])}]}]})
    write_batch(batch, call)
    user = fake.calls[0].messages[1]["content"]
    data = json.loads(user)
    assert data[0]["key"] == 0 and data[0]["past_absence"] == "transport" and data[0]["coming_off_night_shift"]
    keys = re.findall(r'"([A-Za-z_]+)":', user)
    assert not [k for k in keys if k == "id" or k.endswith("_id") or "code" in k or "nationality" in k]
