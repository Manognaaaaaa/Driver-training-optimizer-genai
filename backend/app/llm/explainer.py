"""Explainer (Phase 9): the alert message a trainer reads above the top plans.

Code builds a fact sheet (counts, percentages, dates and the trainer names of new sessions; no driver
names, no ids, no nationality: rules 2 and 3). One `explainer` call writes the title, summary, bullets
and a headline and trade-off per plan. Code then checks the text against the sheet (grounding):

- every number must match a sheet number (rounding and % allowed)
- every person name must be in the sheet: a trainer or driver name from the database that is not in the
  sheet fails, and so does a run of two or more capitalised words that is not known vocabulary
- every plan_rank must exist, and every ranked plan must have exactly one entry

A failed check gets one retry with the list of problems. A second failure, or no LLM at all, gives a
deterministic template built from the same sheet. Nothing here writes schedule data; the message is
stored in alert.details["message"] and audited (rule 9).
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.llm.base import ChatMessage, LLMError, LLMRequest, LLMResult
from app.llm.prompts import load_prompt, prompt_version
from app.llm.schemas import ExplainerReply
from app.models import Alert, Course, Depot, Driver, LLMCall, Room, Trainer
from app.models import Plan as PlanRow
from app.services import audit
from app.services.constraints import when
from app.services.forecasting import forecast_all
from app.simulator.llm_text import clean_text

TASK = "explainer"
PROMPT = ("explainer", 1)
TEMPERATURE = 0.3
MAX_TOKENS = 1500
RETRY_MESSAGE = ("Your reply failed the fact check against the sheet: {problems}. Rewrite it using only numbers "
                 "and names from the sheet. Reply with only the corrected JSON.")

LLMCallFn = Callable[[LLMRequest], LLMResult]

SHORTFALL_TEXT = {
    "capacity_gap": "not enough seats scheduled",
    "attendance_gap": "drivers not showing up to booked sessions",
    "pool_gap": "too few drivers left who still need the course",
}

# Words that may start a capitalised run without being a name (sentence starts, plan words).
COMMON_WORDS = {
    "a", "about", "add", "adding", "adds", "all", "also", "an", "and", "at", "best", "book", "booking", "bookings",
    "books", "but", "by", "chance", "changes", "course", "driver", "drivers", "each", "every", "extra", "fair",
    "fairer", "fairest", "few", "fewer", "fewest", "fill", "for", "forecast", "free", "from", "gap", "high",
    "higher", "highest", "if", "in", "into", "is", "it", "its", "keep", "keeps", "less", "low", "lower", "more",
    "most", "move", "moves", "moving", "new", "next", "no", "now", "of", "on", "one", "only", "option", "or",
    "plan", "plans", "raise", "raises", "risk", "room", "seat", "seats", "session", "sessions", "shift", "shifts",
    "so", "strong", "alternative", "target", "the", "their", "these", "this", "three", "to", "trainer", "two",
    "uses", "using", "via", "with", "without", "week", "weeks", "year", "yet", "hitting", "hit", "likely",
    "miss", "missing", "may", "will", "could", "behind", "pace", "show", "up", "attendance", "completions",
    "depot", "depots", "night", "day", "rotating", "evening", "morning", "afternoon",
}
DAY_MONTH_WORDS = {
    "sun", "sunday", "mon", "monday", "tue", "tuesday", "wed", "wednesday", "thu", "thursday", "fri", "friday",
    "sat", "saturday", "jan", "january", "feb", "february", "mar", "march", "apr", "april", "may", "jun", "june",
    "jul", "july", "aug", "august", "sep", "sept", "september", "oct", "october", "nov", "november", "dec",
    "december",
}
NUMBER_RE = re.compile(r"\d+(?:\.\d+)?")
CAP_RUN_RE = re.compile(r"\b[A-Z][a-zA-Z'-]*(?:\s+[A-Z][a-zA-Z'-]*)+\b")


# ---- fact sheet --------------------------------------------------------------------------------

def _pct(x: float) -> int:
    return int(round(float(x) * 100))


def reason_sentences(reasons: list[dict[str, Any]]) -> list[str]:
    """The forecast's structured reasons as short plain sentences (the same facts the UI shows)."""
    out = []
    for r in reasons:
        code = r.get("code")
        if code == "few_sessions":
            out.append(f"Only {r['completed']} sessions have finished so far, so the forecast is rough.")
        elif code == "behind_pace":
            out.append(f"{r['attended']} completions so far, behind the pace of {r['pace']}.")
        elif code == "pool_short":
            out.append(f"Only {r['pool_left']} drivers still need the course, for a gap of {r['gap']}.")
        elif code == "pool_tight":
            out.append(f"{r['pool_left']} drivers still need the course, for a gap of {r['gap']}.")
        elif code == "seats_short":
            out.append(f"Only {r['seats_left']} free seats are scheduled for a gap of {r['gap']}.")
        elif code == "low_show_up":
            out.append(f"Show-up is {_pct(r['value'])}% against {_pct(r['fleet'])}% across all courses.")
        elif code == "low_fill":
            out.append(f"Upcoming sessions are only {_pct(r['value'])}% full.")
        elif code == "projected_short":
            out.append(f"The forecast is {r['projected']} against a target of {r['target']}.")
    return out


def ranked_plans(db: Session, run_id: int) -> list[PlanRow]:
    return list(db.scalars(select(PlanRow).where(PlanRow.run_id == run_id, PlanRow.rank.is_not(None))
                           .order_by(PlanRow.rank)))


def build_fact_sheet(db: Session, alert: Alert, plans: list[PlanRow], now: datetime) -> dict[str, Any]:
    course = db.get(Course, alert.course_id)
    fc = forecast_all(db, now)[alert.course_id]
    trainers = {t.id: t.name for t in db.scalars(select(Trainer))}
    rooms = {r.id: r.name for r in db.scalars(select(Room))}
    sheet_plans = []
    for p in plans:
        s = p.scores or {}
        new = [{"when": when(datetime.fromisoformat(a["start"]) if isinstance(a["start"], str) else a["start"]),
                "trainer": trainers.get(a["trainer_id"], "a trainer"), "room": rooms.get(a["room_id"], "a room")}
               for a in p.actions if a.get("type") == "add_session"]
        moves, enrolls = int(s.get("n_moves", 0)), int(s.get("n_enrolls", 0))
        sheet_plans.append({
            "plan_rank": p.rank, "tag": p.tag, "expected_gain": round(float(s.get("expected_gain", 0)), 1),
            "p_hit_after_pct": _pct(s.get("p_hit_after", 0)), "moves": moves, "enrolls": enrolls,
            "changes": moves + enrolls, "new_sessions": new, "fairness_gap": int(s.get("fairness_gap", 0)),
        })
    return {
        "course": course.name, "year": now.year, "target": fc.facts.target, "attended": fc.facts.attended,
        "forecast": int(round(fc.projection.projected)), "p_hit_before_pct": _pct(fc.projection.p_hit),
        "shortfall": SHORTFALL_TEXT.get(alert.shortfall_type, alert.shortfall_type.replace("_", " ")),
        "reasons": reason_sentences(fc.reasons), "plans": sheet_plans,
    }


# ---- grounding ---------------------------------------------------------------------------------

def _walk(value: Any):
    if isinstance(value, dict):
        for v in value.values():
            yield from _walk(v)
    elif isinstance(value, list):
        for v in value:
            yield from _walk(v)
    else:
        yield value


def allowed_numbers(sheet: dict[str, Any]) -> set[float]:
    """Every number in the sheet, with the roundings and % forms a writer may use."""
    base: set[float] = set()
    for v in _walk(sheet):
        if isinstance(v, bool):
            continue
        if isinstance(v, (int, float)):
            base.add(float(v))
        elif isinstance(v, str):
            base |= {float(x) for x in NUMBER_RE.findall(v)}
    out = set(base)
    for v in base:
        out |= {float(round(v)), round(v, 1)}
        if 0 <= v <= 1:
            out |= {float(round(v * 100)), round(v * 100, 1)}
    return out


def sheet_names(sheet: dict[str, Any]) -> set[str]:
    return {s["trainer"] for p in sheet["plans"] for s in p["new_sessions"]}


def _texts(reply: ExplainerReply) -> list[tuple[str, str]]:
    out = [("title", reply.title), ("summary", reply.summary)]
    out += [(f"bullet {i + 1}", b) for i, b in enumerate(reply.bullets)]
    for p in reply.plans:
        out += [(f"plan {p.plan_rank} headline", p.headline), (f"plan {p.plan_rank} tradeoff", p.tradeoff)]
    return out


@dataclass
class Vocabulary:
    """What a grounded text may name: known people (to catch names not in the sheet) and known words."""
    people: list[str]                 # every trainer and driver full name in the database
    trainer_first: dict[str, str]     # trainer first name (lower) -> full name
    words: set[str] = field(default_factory=set)


def build_vocabulary(db: Session, sheet: dict[str, Any]) -> Vocabulary:
    trainers = list(db.scalars(select(Trainer.name)))
    people = trainers + list(db.scalars(select(Driver.name)))
    first = {}
    for t in trainers:
        parts = t.split()
        if parts and len(parts[0]) >= 3:
            first[parts[0].lower()] = t
    words = set(COMMON_WORDS) | DAY_MONTH_WORDS
    names = (list(db.scalars(select(Course.name))) + list(db.scalars(select(Room.name)))
             + list(db.scalars(select(Depot.name))))
    for text in names + [str(v) for v in _walk(sheet) if isinstance(v, str)]:
        words |= {w.lower().strip(".,:;'\"()") for w in text.split()}
    return Vocabulary(people=people, trainer_first=first, words=words)


def _close(x: float, allowed: set[float]) -> bool:
    return any(abs(x - a) < 1e-6 for a in allowed)


def check_grounding(reply: ExplainerReply, sheet: dict[str, Any], vocab: Vocabulary) -> list[str]:
    """Problems found, in plain words for the retry message. Empty means grounded."""
    problems: list[str] = []
    numbers = allowed_numbers(sheet)
    allowed_people = sheet_names(sheet)
    allowed_lower = {n.lower() for n in allowed_people}
    for where, text in _texts(reply):
        for raw in NUMBER_RE.findall(text):
            if not _close(float(raw), numbers):
                problems.append(f"{where}: the number {raw} is not in the sheet")
        low = text.lower()
        flagged: set[str] = set()
        for person in vocab.people:
            if person.lower() not in allowed_lower and re.search(rf"\b{re.escape(person.lower())}\b", low):
                flagged.add(person)
        for first, full in vocab.trainer_first.items():
            if full.lower() not in allowed_lower and re.search(rf"\b{re.escape(first)}\b", text.lower()) \
                    and re.search(rf"\b{re.escape(first.capitalize())}\b", text):
                flagged.add(full)
        for run in CAP_RUN_RE.findall(text):
            unknown = [w for w in run.split() if w.lower().strip("'") not in vocab.words]
            if len(unknown) >= 2 and run.lower() not in allowed_lower:
                flagged.add(run)
        problems += [f"{where}: the name '{n}' is not in the sheet" for n in sorted(flagged)]
    ranks = [p["plan_rank"] for p in sheet["plans"]]
    seen = [p.plan_rank for p in reply.plans]
    for r in seen:
        if r not in ranks:
            problems.append(f"plan_rank {r} does not exist (the plans are {ranks})")
    for r in ranks:
        if seen.count(r) != 1:
            problems.append(f"plan_rank {r} needs exactly one entry")
    return problems


# ---- template ----------------------------------------------------------------------------------

def _cut(text: str, n: int) -> str:
    return text if len(text) <= n else text[: n - 3].rstrip(" ,.") + "..."


def template_message(sheet: dict[str, Any]) -> ExplainerReply:
    """A deterministic message from the same facts. Always grounded."""
    n = len(sheet["plans"])
    best = max((p["p_hit_after_pct"] for p in sheet["plans"]), default=sheet["p_hit_before_pct"])
    most = max((p["expected_gain"] for p in sheet["plans"]), default=0)
    plans_word = "One plan" if n == 1 else f"{n} plans"
    if best > sheet["p_hit_before_pct"]:
        offer = f"{plans_word} can raise the chance to as much as {best}%."
    else:
        offer = (f"{plans_word} add up to about {most} more completions, but the target stays out of reach "
                 f"this year.")
    title = _cut(f"{sheet['course']} may miss its target of {sheet['target']}", 80)
    summary = _cut(
        f"{sheet['course']} has {sheet['attended']} of {sheet['target']} completions and is forecast to reach about "
        f"{sheet['forecast']}, a {sheet['p_hit_before_pct']}% chance of hitting the target. "
        f"The main problem is {sheet['shortfall']}. {offer}", 300)
    plans = []
    for p in sheet["plans"]:
        new = len(p["new_sessions"])
        what = [f"book {p['enrolls']} drivers"] if p["enrolls"] else []
        if p["moves"]:
            what.append(f"move {p['moves']} bookings")
        if new:
            first = p["new_sessions"][0]
            what.insert(0, f"add {new} new session{'s' if new != 1 else ''} (first {first['when']}, "
                           f"{first['trainer']})")
        text = ", ".join(what) or "small changes"
        headline = _cut(text[0].upper() + text[1:], 90)
        tradeoff = _cut(f"About {p['expected_gain']} more completions and a {p['p_hit_after_pct']}% chance, for "
                        f"{p['changes']} booking changes. Fairness gap {p['fairness_gap']}.", 140)
        plans.append({"plan_rank": p["plan_rank"], "headline": headline, "tradeoff": tradeoff})
    return ExplainerReply(title=title, summary=summary,
                          bullets=[_cut(b, 160) for b in sheet["reasons"][:4]], plans=plans)


# ---- the call ----------------------------------------------------------------------------------

@dataclass
class Explanation:
    message: dict[str, Any]
    tokens: int = 0
    attempts: int = 0


def _request(alert: Alert, messages: list[ChatMessage], retry: bool) -> LLMRequest:
    name, version = PROMPT
    return LLMRequest(task=TASK, messages=messages, response_schema=ExplainerReply,
                      prompt_version=prompt_version(name, version), temperature=TEMPERATURE, max_tokens=MAX_TOKENS,
                      cache_policy="bypass" if retry else "use", reasoning_effort="low",
                      related_type="alert", related_id=alert.id)


def _clean(reply: ExplainerReply) -> ExplainerReply:
    return ExplainerReply(
        title=clean_text(reply.title), summary=clean_text(reply.summary),
        bullets=[clean_text(b) for b in reply.bullets],
        plans=[p.model_copy(update={"headline": clean_text(p.headline), "tradeoff": clean_text(p.tradeoff)})
               for p in reply.plans])


def explain(db: Session, alert: Alert, plans: list[PlanRow], call: LLMCallFn, now: datetime) -> Explanation:
    """Write and check the message. Never raises for an LLM problem: falls back to the template."""
    sheet = build_fact_sheet(db, alert, plans, now)
    vocab = build_vocabulary(db, sheet)
    name, version = PROMPT
    messages = [ChatMessage(role="system", content=load_prompt(name, version)),
                ChatMessage(role="user", content=json.dumps(sheet, ensure_ascii=False))]
    first_call_id = db.scalar(select(func.max(LLMCall.id))) or 0
    tokens = attempts = 0
    all_problems: list[list[str]] = []
    reply: ExplainerReply | None = None
    error = None
    for attempt in range(2):
        attempts += 1
        try:
            result = call(_request(alert, messages, retry=attempt > 0))
        except LLMError as exc:
            error = str(exc)[:300]
            break
        except Exception as exc:  # noqa: BLE001 - a broken explainer must never block valid plans
            error = f"{exc.__class__.__name__}: {exc}"[:300]
            break
        tokens += result.input_tokens + result.output_tokens
        candidate = _clean(result.parsed)
        problems = check_grounding(candidate, sheet, vocab)
        all_problems.append(problems)
        if not problems:
            reply = candidate
            break
        messages = messages + [ChatMessage(role="assistant", content=result.raw_text),
                               ChatMessage(role="user", content=RETRY_MESSAGE.format(problems="; ".join(problems)))]

    source = "llm" if reply is not None else "template"
    if reply is None:
        reply = template_message(sheet)
    call_ids = list(db.scalars(select(LLMCall.id).where(LLMCall.id > first_call_id, LLMCall.related_type == "alert",
                                                         LLMCall.related_id == alert.id).order_by(LLMCall.id)))
    message = {
        **reply.model_dump(mode="json"), "source": source,
        "grounding": {"ok": source == "llm", "attempts": attempts, "problems": all_problems, "error": error},
        "llm_call_ids": call_ids, "llm_call_id": call_ids[-1] if call_ids else None,
        "prompt_version": prompt_version(name, version), "run_id": plans[0].run_id if plans else None,
        "written_at": now.isoformat(),
    }
    return Explanation(message=message, tokens=tokens, attempts=attempts)


def explain_alert(db: Session, alert: Alert, run_id: int, call: LLMCallFn, now: datetime) -> Explanation:
    """Explain the ranked plans of one run and store the message on the alert. Flushes; caller commits."""
    out = explain(db, alert, ranked_plans(db, run_id), call, now)
    alert.details = {**(alert.details or {}), "message": out.message}
    db.flush()
    audit.record(db, "alert_explained", "alert", alert.id, actor="agent" if out.message["source"] == "llm" else "system",
                 run_id=run_id, source=out.message["source"], attempts=out.attempts,
                 problems=sum(len(p) for p in out.message["grounding"]["problems"]),
                 llm_call_id=out.message["llm_call_id"], tokens=out.tokens)
    return out
