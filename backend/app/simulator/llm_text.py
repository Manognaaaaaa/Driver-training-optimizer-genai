"""LLM-written text data for the simulator (task "synth"). Run once, after seeding:

    python -m app.simulator.llm_text --seed 42

Writes three JSON files to backend/data/generated/ (committed, so seeding never needs an LLM)
and docs/synthetic_text_report.md.

- absence_reasons.json       60 reasons drivers give for being absent, with a category
- driver_notes.json          40 one-line work notes for code-sampled profiles (shift, depot, years)
- disruption_messages.json   60 messages a coordinator might type, each labelled by code with the
                             structured events it describes (the Phase 8 parser test set)

Every call goes through the LLM router (CLAUDE.md rule 8). The LLM never sees database IDs or
nationality (rules 2 and 3). Code picks the facts and writes the labels; the LLM only writes text.
Every item is leak-checked, and failing items are asked for again, a capped number of times.
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path

from pydantic import BaseModel
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.config import BACKEND_DIR
from app.llm.base import ChatMessage, LLMError, LLMRequest
from app.llm.prompts import load_prompt, prompt_version
from app.llm.schemas import (
    ABSENCE_CATEGORIES,
    AbsenceReasonsReply,
    DisruptionMessagesReply,
    DriverNotesReply,
)
from app.models import Course, Depot, Driver, LLMCall, Room, Trainer, TrainingSession
from app.models._common import wall_clock_now
from app.simulator import rules
from app.simulator.engine import GENERATED_DIR

TASK = "synth"
# Prompt version per prompt file. Bump one when its file changes.
PROMPT_VERSIONS = {"synth_absence_reasons": 1, "synth_driver_notes": 1, "synth_disruptions": 2}
TEMPERATURE = 0.9
MAX_TOKENS = 3000
MAX_EXTRA_CALLS = 4

ABSENCE_COUNT, ABSENCE_BATCH = 60, 20
NOTES_COUNT, NOTES_BATCH = 40, 10
DISRUPTION_COUNT, DISRUPTION_BATCH = 60, 10
TWO_FACT_COUNT, HARD_COUNT = 10, 10

# Fixed "today" for the parser test set, so relative dates ("tomorrow") have one meaning.
DISRUPTION_TODAY = date(rules.SIM_YEAR, 3, 1)

REPORT_PATH = BACKEND_DIR.parent / "docs" / "synthetic_text_report.md"

TIME_OF_DAY = {9: "morning", 14: "afternoon", 18: "evening"}
EVENT_FIELDS = ("event_type", "trainer_name", "room_name", "course_name", "driver_name",
                "start_date", "end_date", "time_of_day")
EVENT_TYPES = ("trainer_absent", "room_closed", "session_cancelled", "driver_absent")
ABSENCE_FOCUS = ("health and family", "work and transport", "other, plus a mix of every category")

_EMPLOYEE_CODE = re.compile(r"\bD\d{4}\b")
_ID_WORD = re.compile(r"\bids?\b", re.IGNORECASE)
_NATIONALITY = re.compile(r"\b(" + "|".join(re.escape(w) for w in rules.NATIONALITY_WORDS) + r")\b", re.IGNORECASE)


class GenerationError(RuntimeError):
    pass


def leak_reason(text: str) -> str | None:
    """Why a generated text must be rejected, or None if it is clean."""
    if _EMPLOYEE_CODE.search(text):
        return "employee code"
    if _ID_WORD.search(text):
        return "the word id"
    if m := _NATIONALITY.search(text):
        return f"nationality word '{m.group(0)}'"
    return None


# ---- calling the router ---------------------------------------------------------------------

@dataclass
class Generator:
    """Wraps the router for the synth task. `pause` waits between calls to stay inside Groq's
    per-minute token limit on live runs; tests use 0."""

    call: Callable[[LLMRequest], object]
    seed: int
    nonce_suffix: str = ""
    pause: float = 0.0
    sleep: Callable[[float], None] = time.sleep
    calls: int = 0
    providers: dict[str, int] = field(default_factory=dict)
    rejected: dict[str, int] = field(default_factory=dict)
    _last_was_live: bool = False

    def ask(self, name: str, schema: type[BaseModel], nonce: str, **values) -> BaseModel:
        if self.pause and self._last_was_live:
            self.sleep(self.pause)
        self.calls += 1
        request = LLMRequest(
            task=TASK,
            messages=[ChatMessage(role="user", content=load_prompt(name, PROMPT_VERSIONS[name], **values))],
            response_schema=schema,
            prompt_version=prompt_version(name, PROMPT_VERSIONS[name]),
            temperature=TEMPERATURE,
            max_tokens=MAX_TOKENS,
            cache_policy="use",
            sample_nonce=f"{self.seed}:{nonce}{self.nonce_suffix}",
        )
        result = self.call(request)
        self._last_was_live = not result.cache_hit
        self.providers[result.provider] = self.providers.get(result.provider, 0) + 1
        return result.parsed

    def reject(self, kind: str) -> None:
        self.rejected[kind] = self.rejected.get(kind, 0) + 1


_PUNCT = str.maketrans({"\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-",
                        "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"',
                        "\u00a0": " ", "\u202f": " ", "\u2009": " "})


def clean_text(text: str) -> str:
    """Plain ASCII dashes, quotes and spaces, single-spaced."""
    return " ".join(text.translate(_PUNCT).split())


def _normal(text: str) -> str:
    return re.sub(r"[^a-z0-9 ]", "", text.lower()).strip()


# ---- absence reasons ------------------------------------------------------------------------

def generate_absence_reasons(gen: Generator, count: int = ABSENCE_COUNT, batch: int = ABSENCE_BATCH) -> list[dict]:
    items: list[dict] = []
    seen: set[str] = set()
    max_calls = -(-count // batch) + MAX_EXTRA_CALLS
    for attempt in range(max_calls):
        if len(items) >= count:
            break
        existing = "\n".join(f"- {i['text']}" for i in items[-40:]) or "(none yet)"
        reply = gen.ask("synth_absence_reasons", AbsenceReasonsReply, f"absence:{attempt}",
                        count=min(batch, count - len(items) + 2),
                        focus=ABSENCE_FOCUS[attempt % len(ABSENCE_FOCUS)], existing=existing)
        for it in reply.items:
            text = clean_text(it.text)
            if leak_reason(text):
                gen.reject("absence_reasons")
                continue
            key = _normal(text)
            if key in seen:
                continue
            seen.add(key)
            items.append({"text": text, "category": it.category})
            if len(items) >= count:
                break
    if len(items) < count:
        raise GenerationError(f"Only {len(items)} of {count} absence reasons after {max_calls} calls")
    return items


# ---- driver notes ---------------------------------------------------------------------------

def sample_profiles(db: Session, seed: int, count: int = NOTES_COUNT) -> list[dict]:
    """Code picks the profiles: shift, depot and years of service only. No names, IDs or nationality."""
    depots = {d.id: d.name for d in db.scalars(select(Depot))}
    drivers = db.scalars(select(Driver).where(Driver.is_active.is_(True)).order_by(Driver.id)).all()
    if len(drivers) < count:
        raise GenerationError("Not enough drivers. Run the seed first: python -m app.simulator.seed --seed 42 --reset")
    picked = random.Random(f"{seed}:driver-notes").sample(drivers, count)
    year_start = date(rules.SIM_YEAR, 1, 1)
    return [{"shift": d.shift, "depot": depots[d.depot_id],
             "years_of_service": max(0, (year_start - d.hire_date).days // 365)} for d in picked]


def generate_driver_notes(gen: Generator, profiles: list[dict], batch: int = NOTES_BATCH) -> list[dict]:
    notes: dict[int, str] = {}
    seen: set[str] = set()
    pending = list(range(len(profiles)))
    max_calls = -(-len(profiles) // batch) + MAX_EXTRA_CALLS
    for attempt in range(max_calls):
        if not pending:
            break
        chunk = pending[:batch]
        lines = "\n".join(
            f"{n}. shift: {profiles[i]['shift']}, depot: {profiles[i]['depot']}, "
            f"years of service: {profiles[i]['years_of_service']}"
            for n, i in enumerate(chunk, start=1)
        )
        reply = gen.ask("synth_driver_notes", DriverNotesReply, f"notes:{attempt}:{chunk[0]}", profiles=lines)
        for it in reply.items:
            if not 1 <= it.index <= len(chunk):
                continue
            note = clean_text(it.note)
            if leak_reason(note) or _normal(note) in seen:
                gen.reject("driver_notes")
                continue
            seen.add(_normal(note))
            notes[chunk[it.index - 1]] = note
        pending = [i for i in pending if i not in notes]
    if pending:
        raise GenerationError(f"{len(pending)} driver notes still missing after {max_calls} calls")
    return [{**profiles[i], "note": notes[i]} for i in range(len(profiles))]


# ---- disruption messages --------------------------------------------------------------------

@dataclass
class Case:
    events: list[dict]
    hard_hint: str | None = None

    @property
    def description(self) -> str:
        text = " Also: ".join(describe_event(e) for e in self.events)
        return f"{text} HARD: {self.hard_hint}" if self.hard_hint else text


def _fmt(d: date) -> str:
    return f"{d.strftime('%a')} {d.day} {d.strftime('%b %Y')}"


def _span(e: dict) -> str:
    start, end = date.fromisoformat(e["start_date"]), date.fromisoformat(e["end_date"])
    return f"on {_fmt(start)}" if start == end else f"from {_fmt(start)} to {_fmt(end)}"


def describe_event(e: dict) -> str:
    match e["event_type"]:
        case "trainer_absent":
            return f"Trainer {e['trainer_name']} is absent {_span(e)}."
        case "room_closed":
            return f"The room \"{e['room_name']}\" is closed {_span(e)}."
        case "driver_absent":
            return f"Driver {e['driver_name']} is absent {_span(e)}."
        case "session_cancelled":
            hour = {"morning": "09:00", "afternoon": "14:00", "evening": "18:00"}[e["time_of_day"]]
            return f"The {e['course_name']} session {_span(e)} at {hour} ({e['time_of_day']}) is cancelled."
    raise ValueError(e["event_type"])


HARD_HINTS = {
    "misspell": "Misspell the person's name slightly (one or two letters wrong).",
    "first_name": "Use only the person's first name.",
    "loose_room": "Refer to the room loosely, by its depot and a short or informal form of its name.",
    "relative_date": "Do not write the date. Write exactly '{phrase}' instead.",
}


def relative_phrase(day: date, today: date) -> str:
    """Words that name `day` exactly, seen from `today` (weeks run Sunday to Saturday)."""
    days = (day - today).days
    weekday = day.strftime("%A")
    if days == 1:
        return "tomorrow"
    if days == 2:
        return "the day after tomorrow"
    week_start = today - timedelta(days=(today.weekday() + 1) % 7)
    weeks_ahead = (day - week_start).days // 7
    if weeks_ahead == 0:
        return f"this {weekday}"
    if weeks_ahead == 1:
        return f"{weekday} next week"
    return f"{weekday} in {weeks_ahead} weeks"


def build_disruption_cases(db: Session, seed: int, count: int = DISRUPTION_COUNT,
                           two_fact: int = TWO_FACT_COUNT, hard: int = HARD_COUNT) -> list[Case]:
    """Code picks every fact from the seeded data and writes the label."""
    rng = random.Random(f"{seed}:disruption-cases")
    today = DISRUPTION_TODAY
    trainers = list(db.scalars(select(Trainer.name).order_by(Trainer.id)))
    rooms = list(db.scalars(select(Room.name).order_by(Room.id)))
    drivers = list(db.scalars(select(Driver.name).where(Driver.is_active.is_(True)).order_by(Driver.id)))
    if not (trainers and rooms and drivers):
        raise GenerationError("No seeded data. Run the seed first: python -m app.simulator.seed --seed 42 --reset")
    first_counts: dict[str, int] = {}
    for n in drivers:
        first_counts[n.split()[0]] = first_counts.get(n.split()[0], 0) + 1
    shared_first = [n for n in drivers if first_counts[n.split()[0]] > 1] or drivers

    window = (datetime.combine(today + timedelta(days=2), datetime.min.time()),
              datetime.combine(today + timedelta(days=22), datetime.min.time()))
    sessions = db.execute(
        select(Course.name, TrainingSession.start).join(Course, Course.id == TrainingSession.course_id)
        .where(TrainingSession.start >= window[0], TrainingSession.start < window[1])
        .order_by(TrainingSession.start, TrainingSession.id)
    ).all()
    if not sessions:
        raise GenerationError("No sessions found in the weeks after the test-set date")

    def event(kind: str, hint: str | None) -> dict:
        e = dict.fromkeys(EVENT_FIELDS)
        e["event_type"] = kind
        if kind == "session_cancelled":
            course, start = rng.choice(sessions)
            e.update(course_name=course, start_date=start.date().isoformat(), end_date=start.date().isoformat(),
                     time_of_day=TIME_OF_DAY[start.hour])
            return e
        start = today + timedelta(days=rng.randint(1, 20))
        end = start + timedelta(days=rng.randint(0, 2))
        e.update(start_date=start.isoformat(), end_date=end.isoformat())
        if kind == "trainer_absent":
            e["trainer_name"] = rng.choice(trainers)
        elif kind == "room_closed":
            e["room_name"] = rng.choice(rooms)
        else:
            e["driver_name"] = rng.choice(shared_first if hint == "first_name" else drivers)
        return e

    singles = count - two_fact
    kinds = [EVENT_TYPES[i % len(EVENT_TYPES)] for i in range(singles)]
    rng.shuffle(kinds)
    hard_slots = set(rng.sample(range(singles), min(hard, singles)))
    name_toggle = 0
    cases: list[Case] = []
    for i, kind in enumerate(kinds):
        hint = None
        if i in hard_slots:
            if kind in ("trainer_absent", "driver_absent"):
                hint = ("misspell", "first_name")[name_toggle % 2]
                name_toggle += 1
            else:
                hint = "loose_room" if kind == "room_closed" else "relative_date"
        e = event(kind, hint)
        text = HARD_HINTS[hint].format(phrase=relative_phrase(date.fromisoformat(e["start_date"]), today)) if hint else None
        cases.append(Case(events=[e], hard_hint=text))
    for _ in range(two_fact):
        a, b = rng.sample(EVENT_TYPES, 2)
        cases.append(Case(events=[event(a, None), event(b, None)]))
    rng.shuffle(cases)
    return cases


def generate_disruption_messages(gen: Generator, cases: list[Case], batch: int = DISRUPTION_BATCH) -> list[dict]:
    messages: dict[int, str] = {}
    seen: set[str] = set()
    pending = list(range(len(cases)))
    max_calls = -(-len(cases) // batch) + MAX_EXTRA_CALLS
    for attempt in range(max_calls):
        if not pending:
            break
        chunk = pending[:batch]
        lines = "\n".join(f"{n}. {cases[i].description}" for n, i in enumerate(chunk, start=1))
        reply = gen.ask("synth_disruptions", DisruptionMessagesReply, f"disruptions:{attempt}:{chunk[0]}",
                        today=f"{_fmt(DISRUPTION_TODAY)}", cases=lines)
        for it in reply.items:
            if not 1 <= it.case <= len(chunk):
                continue
            text = clean_text(it.message)
            if leak_reason(text) or _normal(text) in seen:
                gen.reject("disruption_messages")
                continue
            seen.add(_normal(text))
            messages[chunk[it.case - 1]] = text
        pending = [i for i in pending if i not in messages]
    if pending:
        raise GenerationError(f"{len(pending)} disruption messages still missing after {max_calls} calls")
    return [
        {"case": n, "message": messages[i], "today": DISRUPTION_TODAY.isoformat(),
         "hard": cases[i].hard_hint is not None, "hard_hint": cases[i].hard_hint,
         "two_facts": len(cases[i].events) > 1, "events": cases[i].events}
        for n, i in enumerate(range(len(cases)), start=1)
    ]


# ---- files and report -----------------------------------------------------------------------

def bigram_diversity(texts: list[str]) -> float:
    """Distinct word bigrams / total word bigrams across all texts (1.0 = no repeats)."""
    grams = []
    for t in texts:
        words = re.findall(r"[a-z0-9']+", t.lower())
        grams.extend(zip(words, words[1:], strict=False))
    return round(len(set(grams)) / len(grams), 3) if grams else 0.0


def write_json(path: Path, seed: int, prompt: str, items: list[dict], **extra) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    body = {"seed": seed, "prompt_version": prompt_version(prompt, PROMPT_VERSIONS[prompt]), **extra,
            "count": len(items), "items": items}
    path.write_text(json.dumps(body, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def synth_usage_since(db: Session, since: datetime) -> dict:
    row = db.execute(
        select(func.count(), func.coalesce(func.sum(LLMCall.input_tokens), 0),
               func.coalesce(func.sum(LLMCall.output_tokens), 0),
               func.coalesce(func.sum(case((LLMCall.cache_hit.is_(True), 1), else_=0)), 0))
        .where(LLMCall.task == TASK, LLMCall.created_at >= since)
    ).one()
    return {"attempts": row[0], "input_tokens": int(row[1]), "output_tokens": int(row[2]), "cache_hits": int(row[3])}


def render_report(seed: int, absence: list[dict], notes: list[dict], disruptions: list[dict],
                  gen: Generator, usage: dict, total: dict | None = None) -> str:
    total = total or usage
    def sample_rows(rows: list[str]) -> str:
        return "\n".join(f"{n}. {r}" for n, r in enumerate(rows[:10], start=1))

    cats: dict[str, int] = {c: 0 for c in ABSENCE_CATEGORIES}
    for a in absence:
        cats[a["category"]] += 1
    hard = [d for d in disruptions if d["hard"]]
    two = [d for d in disruptions if d["two_facts"]]
    types: dict[str, int] = {}
    for d in disruptions:
        for e in d["events"]:
            types[e["event_type"]] = types.get(e["event_type"], 0) + 1
    providers = ", ".join(f"{p} {n}" for p, n in sorted(gen.providers.items())) or "none"
    rejected = ", ".join(f"{k} {v}" for k, v in sorted(gen.rejected.items())) or "none"

    return f"""# Synthetic text report

Generated by `python -m app.simulator.llm_text --seed {seed}` (task `synth`, prompts {', '.join(prompt_version(k, v) for k, v in PROMPT_VERSIONS.items())}).
Code chose every fact and every label. The LLM only wrote the wording. No database IDs or
nationality were sent to the LLM, and every item passed a leak check (employee codes, the word
"id", nationality words).

## Counts

| File | Items | Distinct bigram ratio |
|---|---|---|
| `absence_reasons.json` | {len(absence)} | {bigram_diversity([a['text'] for a in absence])} |
| `driver_notes.json` | {len(notes)} | {bigram_diversity([n['note'] for n in notes])} |
| `disruption_messages.json` | {len(disruptions)} | {bigram_diversity([d['message'] for d in disruptions])} |

- Absence reasons by category: {", ".join(f"{k} {v}" for k, v in cats.items())}.
- Disruption messages: {len(hard)} hard cases, {len(two)} with two facts. Events by type: {", ".join(f"{k} {v}" for k, v in sorted(types.items()))}.
- The distinct bigram ratio is distinct word pairs divided by all word pairs. Higher means less repetition.

## LLM usage

- Calls this run: {gen.calls} (answered by: {providers}).
- Logged attempts in `llm_calls`, including retries and cache hits: {usage['attempts']}.
- Tokens this run: {usage['input_tokens']:,} in, {usage['output_tokens']:,} out. Cache hits: {usage['cache_hits']}.
- All `synth` calls so far, including earlier runs and prompt versions: {total['attempts']} attempts, {total['input_tokens']:,} tokens in, {total['output_tokens']:,} out.
- Items rejected by the leak or duplicate check and asked for again: {rejected}.

## Samples: absence reasons

{sample_rows([f"{a['text']} ({a['category']})" for a in absence])}

## Samples: driver notes

{sample_rows([f"{n['shift']}, {n['depot']}, {n['years_of_service']} years: {n['note']}" for n in notes])}

## Samples: disruption messages

{sample_rows([f"{'(hard) ' if d['hard'] else ''}{d['message']}" for d in disruptions])}
"""


# ---- main -----------------------------------------------------------------------------------

def run(db: Session, gen: Generator, out_dir: Path = GENERATED_DIR, report_path: Path | None = REPORT_PATH) -> dict:
    started = wall_clock_now() - timedelta(seconds=1)
    absence = generate_absence_reasons(gen)
    notes = generate_driver_notes(gen, sample_profiles(db, gen.seed))
    disruptions = generate_disruption_messages(gen, build_disruption_cases(db, gen.seed))

    write_json(out_dir / "absence_reasons.json", gen.seed, "synth_absence_reasons", absence)
    write_json(out_dir / "driver_notes.json", gen.seed, "synth_driver_notes", notes)
    write_json(out_dir / "disruption_messages.json", gen.seed, "synth_disruptions", disruptions,
               today=DISRUPTION_TODAY.isoformat(), event_fields=list(EVENT_FIELDS))
    usage = synth_usage_since(db, started)
    total = synth_usage_since(db, datetime(2000, 1, 1))
    if report_path is not None:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(render_report(gen.seed, absence, notes, disruptions, gen, usage, total), encoding="utf-8")
    return {"absence_reasons": len(absence), "driver_notes": len(notes),
            "disruption_messages": len(disruptions), "calls": gen.calls, **usage}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Generate LLM-written text data for the simulator.")
    parser.add_argument("--seed", type=int, default=None, help="Seed (default: SEED from .env)")
    parser.add_argument("--fresh", action="store_true", help="New sample nonce, so cached replies are not reused")
    parser.add_argument("--pause", type=float, default=20.0, help="Seconds between calls (Groq per-minute limit)")
    args = parser.parse_args(argv)

    from app.config import get_settings
    from app.database import SessionLocal
    from app.llm.router import call

    seed = args.seed if args.seed is not None else get_settings().SEED
    suffix = f":fresh-{int(time.time())}" if args.fresh else ""
    gen = Generator(call=call, seed=seed, nonce_suffix=suffix, pause=args.pause)
    with SessionLocal() as db:
        try:
            summary = run(db, gen)
        except (GenerationError, LLMError) as exc:
            print(f"Failed: {exc}")
            return 1
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
