"""Disruption parser (Phase 8): a typed message becomes structured events.

One LLM call, task "parser" (temperature 0, cached). The prompt gets today's sim date, a calendar
of the coming weeks, and the names of the trainers, rooms and courses, so the model can tell a
trainer from a driver and write full names. It never gets ids, driver lists, employee codes or
nationality (CLAUDE.md rules 2 and 3). The message itself is the trainer's own words.

The parser only reads text. Matching names to records is the resolver's job (services/resolver.py),
and nothing changes until a trainer confirms (services/disruptions.py).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.llm.base import ChatMessage, LLMError, LLMRequest, LLMResult
from app.llm.prompts import load_prompt, prompt_version
from app.llm.schemas import ParsedDisruption, ParsedEvent
from app.models import Course, Room, Trainer
from app.services.common import sim_now
from app.simulator.llm_text import clean_text

TASK = "parser"
PROMPT = ("disruption_parser", 1)
TEMPERATURE = 0.0
MAX_TOKENS = 1500
MAX_INPUT_CHARS = 1000
CALENDAR_WEEKS = 5
FAILED_MESSAGE = "The AI could not read this message. Please use the manual form."

LLMCall = Callable[[LLMRequest], LLMResult]


@dataclass
class ParseOutcome:
    status: str                                   # ok | failed
    events: list[ParsedEvent] = field(default_factory=list)
    error: str | None = None
    prompt_version: str = prompt_version(*PROMPT)
    provider: str | None = None
    model: str | None = None
    cache_hit: bool = False
    tokens: int = 0
    latency_ms: int = 0

    def trace(self) -> dict[str, Any]:
        return {"prompt_version": self.prompt_version, "provider": self.provider, "model": self.model,
                "cache_hit": self.cache_hit, "tokens": self.tokens, "latency_ms": self.latency_ms,
                "error": self.error}


def week_start(d: date) -> date:
    """The Sunday that starts d's week (weeks run Sunday to Saturday)."""
    return d - timedelta(days=(d.weekday() + 1) % 7)


def calendar_text(today: date, weeks: int = CALENDAR_WEEKS) -> str:
    """'This week: Sun 2026-03-01, Mon 2026-03-02, ...' and so on for the next weeks."""
    start = week_start(today)
    names = ["This week", "Next week"] + [f"In {n} weeks" for n in range(2, weeks)]
    lines = []
    for w in range(weeks):
        days = [start + timedelta(days=7 * w + i) for i in range(7)]
        lines.append(f"{names[w]}: " + ", ".join(f"{d:%a} {d.isoformat()}" for d in days))
    return "\n".join(lines)


def user_message(db: Session, text: str, today: date) -> str:
    trainers = ", ".join(db.scalars(select(Trainer.name).where(Trainer.is_active.is_(True)).order_by(Trainer.name)))
    rooms = ", ".join(db.scalars(select(Room.name).order_by(Room.name)))
    courses = ", ".join(db.scalars(select(Course.name).order_by(Course.name)))
    return (f"Today: {today:%A} {today.isoformat()}.\n"
            f"Calendar:\n{calendar_text(today)}\n"
            f"Trainers: {trainers}.\nRooms: {rooms}.\nCourses: {courses}.\n"
            f"Message: \"{text}\"")


def build_request(db: Session, text: str, today: date, related_id: int | None = None) -> LLMRequest:
    name, version = PROMPT
    return LLMRequest(
        task=TASK,
        messages=[ChatMessage(role="system", content=load_prompt(name, version)),
                  ChatMessage(role="user", content=user_message(db, text, today))],
        response_schema=ParsedDisruption, prompt_version=prompt_version(name, version), temperature=TEMPERATURE,
        max_tokens=MAX_TOKENS, cache_policy="use", reasoning_effort="low",
        related_type="disruption" if related_id is not None else None, related_id=related_id,
    )


def clean_message(text: str) -> str:
    return clean_text(text)[:MAX_INPUT_CHARS]


def parse_text(db: Session, text: str, call: LLMCall, today: date | None = None,
               related_id: int | None = None) -> ParseOutcome:
    """Read one message. Never raises for an LLM failure: returns status 'failed' instead."""
    text = clean_message(text)
    today = today or sim_now(db).date()
    request = build_request(db, text, today, related_id)
    try:
        result = call(request)
    except LLMError as exc:
        return ParseOutcome(status="failed", error=f"{FAILED_MESSAGE} ({exc.kind})")
    parsed: ParsedDisruption = result.parsed
    events = [e.model_copy(update={"note": clean_text(e.note) if e.note else None}) for e in parsed.events]
    return ParseOutcome(status="ok", events=events, provider=result.provider, model=result.model,
                        cache_hit=result.cache_hit, tokens=result.input_tokens + result.output_tokens,
                        latency_ms=result.latency_ms)
