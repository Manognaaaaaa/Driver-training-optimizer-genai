"""Reminder writer (Phase 10): short personal reminders for drivers likely to miss a session.

Up to 10 drivers per `reminders` call. Each driver in the prompt has an index key this module assigns,
first name, course, day, date, time, room, depot, shift, whether they are coming off a night shift, and
the category of an earlier absence if any. Never nationality, ids or employee codes (rules 2 and 3).

Code checks every message (grounding): the exact course, date and time strings must be in it, no other
HH:MM time, at most 60 words, and no pressure words. A message that fails, a key that is missing or
repeated, or a failed call falls back to a deterministic template for that driver, which always passes.
This module only writes text; services/reminders.py stores it.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime

from app.llm.base import ChatMessage, LLMError, LLMRequest, LLMResult
from app.llm.prompts import load_prompt, prompt_version
from app.llm.schemas import RemindersReply
from app.simulator import rules
from app.simulator.llm_text import clean_text

TASK = "reminders"
PROMPT = ("reminders", 1)
TEMPERATURE = 0.5
MAX_TOKENS = 2500
TIME_RE = re.compile(r"\b\d{1,2}:\d{2}\b")
BANNED = ("review", "disciplinary", "discipline", "warning", "penalty", "penalties", "consequence", "consequences",
          "punish", "fired", "must")

LLMCallFn = Callable[[LLMRequest], LLMResult]


@dataclass(frozen=True)
class ReminderInput:
    """What the writer may know about one booking. `key` is the batch index, never a database id."""
    key: int
    first_name: str
    course: str
    day: str              # "Sunday"
    date: str             # "15 March"
    time: str             # "14:00"
    room: str
    depot: str
    shift: str
    coming_off_night_shift: bool = False
    past_absence: str | None = None

    @staticmethod
    def when(start: datetime) -> tuple[str, str, str]:
        return f"{start:%A}", f"{start.day} {start:%B}", f"{start:%H:%M}"

    def prompt_item(self) -> dict:
        return {"key": self.key, "first_name": self.first_name, "course": self.course, "day": self.day,
                "date": self.date, "time": self.time, "room": self.room, "depot": self.depot, "shift": self.shift,
                "coming_off_night_shift": self.coming_off_night_shift, "past_absence": self.past_absence}


@dataclass
class Written:
    key: int
    text: str
    source: str                       # llm | template
    problems: list[str] = field(default_factory=list)


@dataclass
class BatchResult:
    messages: list[Written]
    tokens: int = 0
    llm_called: bool = False
    error: str | None = None


def word_count(text: str) -> int:
    return len(text.split())


def check_message(text: str, inp: ReminderInput) -> list[str]:
    """Problems with one message. Empty means it may be sent."""
    problems = []
    low = text.lower()
    for label, value in (("course", inp.course), ("date", inp.date), ("time", inp.time)):
        if value.lower() not in low:
            problems.append(f"the {label} '{value}' is missing or changed")
    others = sorted({t for t in TIME_RE.findall(text) if t.zfill(5) != inp.time})
    if others:
        problems.append(f"other times appear: {', '.join(others)}")
    if word_count(text) > rules.REMINDER_MAX_WORDS:
        problems.append(f"{word_count(text)} words, more than {rules.REMINDER_MAX_WORDS}")
    bad = [w for w in BANNED if re.search(rf"\b{w}\b", low)]
    if bad:
        problems.append(f"pressure words: {', '.join(bad)}")
    return problems


def template(inp: ReminderInput) -> str:
    rest = " Try to get some rest after your night shift." if inp.coming_off_night_shift else ""
    return (f"Hi {inp.first_name}, a quick reminder: your {inp.course} session is on {inp.day} {inp.date} at "
            f"{inp.time} in {inp.room}, {inp.depot}.{rest} See you there!")


def build_request(batch: Sequence[ReminderInput], related_id: int | None) -> LLMRequest:
    name, version = PROMPT
    return LLMRequest(
        task=TASK,
        messages=[ChatMessage(role="system", content=load_prompt(name, version)),
                  ChatMessage(role="user", content=json.dumps([i.prompt_item() for i in batch], ensure_ascii=False))],
        response_schema=RemindersReply, prompt_version=prompt_version(name, version), temperature=TEMPERATURE,
        max_tokens=MAX_TOKENS, cache_policy="use", reasoning_effort="low",
        related_type="reminder_batch" if related_id is not None else None, related_id=related_id)


def write_batch(batch: Sequence[ReminderInput], call: LLMCallFn | None, related_id: int | None = None) -> BatchResult:
    """One message per input, in input order. Never raises for an LLM problem."""
    by_key = {i.key: i for i in batch}
    if len(by_key) != len(batch):
        raise ValueError("batch keys must be unique")
    replies: dict[int, str] = {}
    dropped: dict[int, str] = {}
    out = BatchResult(messages=[])
    if call is not None and batch:
        out.llm_called = True
        try:
            result = call(build_request(batch, related_id))
            out.tokens = result.input_tokens + result.output_tokens
            seen: dict[int, int] = {}
            for m in result.parsed.messages:
                seen[m.key] = seen.get(m.key, 0) + 1
            for m in result.parsed.messages:
                if m.key not in by_key:
                    continue                                   # an invented key is ignored
                if seen[m.key] > 1:
                    dropped[m.key] = "the key appeared more than once"
                    continue
                replies[m.key] = clean_text(m.text)
        except LLMError as exc:
            out.error = str(exc)[:300]
        except Exception as exc:  # noqa: BLE001 - a broken writer must not stop the simulation
            out.error = f"{exc.__class__.__name__}: {exc}"[:300]

    for inp in batch:
        text = replies.get(inp.key)
        if text is None:
            why = dropped.get(inp.key) or ("no reply for this key" if out.llm_called and not out.error else
                                          out.error or "no LLM")
            out.messages.append(Written(inp.key, template(inp), "template", [why]))
            continue
        problems = check_message(text, inp)
        if problems:
            out.messages.append(Written(inp.key, template(inp), "template", problems))
        else:
            out.messages.append(Written(inp.key, text, "llm"))
    return out
