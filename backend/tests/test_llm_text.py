"""llm_text with FakeLLMClient only (CLAUDE.md rule 7)."""

import json
import re
from datetime import date

import pytest
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from app.config import Settings
from app.llm.base import ProviderReply, estimate_tokens
from app.llm.budget import TokenBudget
from app.llm.fake import FakeCall, FakeLLMClient
from app.llm.router import LLMRouter
from app.llm.schemas import ABSENCE_CATEGORIES
from app.models import Driver
from app.simulator import llm_text, rules
from app.simulator.llm_text import (
    EVENT_FIELDS,
    Generator,
    build_disruption_cases,
    clean_text,
    generate_absence_reasons,
    leak_reason,
    relative_phrase,
)
from app.simulator.seed import seed_database


class WritingFake(FakeLLMClient):
    """Answers every synth prompt with the right number of clean items, read from the prompt."""

    def __init__(self) -> None:
        super().__init__(script={})
        self.n = 0

    def complete(self, messages, model, request):
        self.calls.append(FakeCall(task=request.task, model=model, messages=[dict(m) for m in messages]))
        prompt = messages[-1]["content"]
        if m := re.search(r"Write (\d+) different reasons", prompt):
            items = [{"text": self._text("Absent because of matter"), "category": ABSENCE_CATEGORIES[i % 5]}
                     for i in range(int(m.group(1)))]
        elif "Profiles:" in prompt:
            count = len(re.findall(r"^\d+\. shift:", prompt, re.M))
            items = [{"index": i, "note": self._text("Reliable on the route, note")} for i in range(1, count + 1)]
        else:
            count = len(re.findall(r"^\d+\. ", prompt.split("Cases:")[1], re.M))
            items = [{"case": i, "message": self._text("Heads up, change for")} for i in range(1, count + 1)]
        text = json.dumps({"items": items})
        return ProviderReply(text=text, input_tokens=estimate_tokens(prompt), output_tokens=estimate_tokens(text))

    def _text(self, stem: str) -> str:
        self.n += 1
        return f"{stem} number {self.n}"


def make_gen(engine, provider, seed=42):
    router = LLMRouter([provider], sessionmaker(bind=engine, expire_on_commit=False),
                       Settings(_env_file=None, LLM_CACHE_ENABLED=True, LLM_DEMO_MODE=False),
                       budget=TokenBudget({}), sleep=lambda _s: None)
    return Generator(call=router.call, seed=seed)


@pytest.mark.parametrize("text, bad", [
    ("Driver D0042 called in sick", True),
    ("Please check his ID first", True),
    ("Lost my id card", True),
    ("He is Indian and on leave", True),
    ("Visiting family in Sri Lanka", True),
    ("Stuck in traffic on Sheikh Zayed Road", False),
    ("Did not feel well, idle all day", False),
])
def test_leak_reason(text, bad):
    assert (leak_reason(text) is not None) == bad


@pytest.mark.parametrize("day, phrase", [
    ("2026-03-02", "tomorrow"),
    ("2026-03-03", "the day after tomorrow"),
    ("2026-03-05", "this Thursday"),
    ("2026-03-12", "Thursday next week"),
    ("2026-03-15", "Sunday in 2 weeks"),
])
def test_relative_phrase_from_sunday_first_of_march(day, phrase):
    assert relative_phrase(date.fromisoformat(day), date(2026, 3, 1)) == phrase


def test_clean_text_makes_punctuation_plain():
    assert clean_text("Sat 14 Mar‑Mon 16 Mar, won’t  be in") == "Sat 14 Mar-Mon 16 Mar, won't be in"


def test_leaking_item_is_rejected_and_asked_for_again(engine):
    fake = FakeLLMClient({"synth": [
        {"items": [{"text": "Driver D0012 had a fever", "category": "health"},
                   {"text": "Car would not start", "category": "transport"},
                   {"text": "Car would not start", "category": "transport"}]},
        {"items": [{"text": "Child sick at home", "category": "family"},
                   {"text": "Asked to cover an extra route", "category": "work"}]},
    ]})
    gen = make_gen(engine, fake)
    items = generate_absence_reasons(gen, count=3, batch=3)
    assert [i["text"] for i in items] == ["Car would not start", "Child sick at home", "Asked to cover an extra route"]
    assert gen.rejected == {"absence_reasons": 1}
    assert gen.calls == 2 and fake.remaining("synth") == 0


def test_cases_are_reproducible_with_hard_and_two_fact_labels(db):
    seed_database(db, 42)
    a = build_disruption_cases(db, 42)
    b = build_disruption_cases(db, 42)
    assert [c.events for c in a] == [c.events for c in b]
    assert len(a) == 60
    assert sum(c.hard_hint is not None for c in a) == 10
    assert sum(len(c.events) == 2 for c in a) == 10
    for c in a:
        for e in c.events:
            assert tuple(e) == EVENT_FIELDS
            assert e["start_date"] <= e["end_date"]


def test_run_writes_valid_files_and_never_sends_ids_or_nationality(db, engine, tmp_path):
    seed_database(db, 42)
    fake = WritingFake()
    gen = make_gen(engine, fake)
    summary = llm_text.run(db, gen, out_dir=tmp_path, report_path=tmp_path / "report.md")
    assert summary["absence_reasons"] == 60 and summary["driver_notes"] == 40 and summary["disruption_messages"] == 60
    assert summary["attempts"] == gen.calls  # every call was logged to llm_calls

    absence = json.loads((tmp_path / "absence_reasons.json").read_text(encoding="utf-8"))
    notes = json.loads((tmp_path / "driver_notes.json").read_text(encoding="utf-8"))
    disruptions = json.loads((tmp_path / "disruption_messages.json").read_text(encoding="utf-8"))
    assert absence["count"] == 60 and {i["category"] for i in absence["items"]} <= set(ABSENCE_CATEGORIES)
    assert all(set(n) == {"shift", "depot", "years_of_service", "note"} for n in notes["items"])
    assert sum(d["hard"] for d in disruptions["items"]) == 10
    assert all(d["events"] and d["message"] for d in disruptions["items"])
    for text in [i["text"] for i in absence["items"]] + [n["note"] for n in notes["items"]] + \
            [d["message"] for d in disruptions["items"]]:
        assert leak_reason(text) is None

    # Rules 2 and 3: no employee codes and no nationality value in any prompt. (The prompts do
    # say "do not mention ID numbers or nationality", so only real values are checked here.)
    nationality_values = {n.lower() for n in db.scalars(select(Driver.nationality))}
    demonyms = re.compile(r"\b(" + "|".join(w for w in rules.NATIONALITY_WORDS if not w.startswith("nationalit"))
                          + r")\b", re.IGNORECASE)
    assert fake.calls
    for call in fake.calls:
        assert call.task == "synth"
        for m in call.messages:
            text = m["content"]
            assert not re.search(r"\bD\d{4}\b", text)
            assert not demonyms.search(text), demonyms.search(text)
            assert not any(v in text.lower() for v in nationality_values)

    report = (tmp_path / "report.md").read_text(encoding="utf-8")
    assert "# Synthetic text report" in report and "Distinct bigram ratio" in report


def test_second_run_uses_the_cache(db, engine, tmp_path):
    seed_database(db, 42)
    fake = WritingFake()
    llm_text.run(db, make_gen(engine, fake), out_dir=tmp_path, report_path=None)
    first_calls = len(fake.calls)
    summary = llm_text.run(db, make_gen(engine, fake), out_dir=tmp_path, report_path=None)
    assert len(fake.calls) == first_calls
    assert summary["cache_hits"] >= first_calls
