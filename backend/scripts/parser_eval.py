"""Disruption parser evaluation against the real LLM.

    python -m scripts.parser_eval [--limit N] [--no-wait] [--no-write]

Runs the 60 labelled messages in data/generated/disruption_messages.json through the parser and the
resolver, each with its stored "today". The world is seed 42 (the seed the messages were built from),
in backend/eval.db (ignored by git). That file also keeps the LLM call log and cache, so a second run
of the same prompt costs nothing. Needs GROQ_API_KEY in .env. By default it waits for Groq's
per-minute budget (like strategist_smoke), so every call uses the same model.

Writes docs/parser_eval.md: overall and hard-message metrics, a per-type table and 5 example failures.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import BACKEND_DIR, get_settings
from app.database import Base, ensure_columns, make_engine
from app.llm.disruption_parser import PROMPT, parse_text
from app.llm.providers import build_providers
from app.llm.prompts import prompt_version
from app.llm.router import LLMRouter
from app.llm.schemas import ParsedEvent
from app.models import Course, Driver, Room, Trainer
from app.services.resolver import EventInput, Resolved, resolve
from app.simulator.clock import set_sim_now
from app.simulator.seed import seed_database
from scripts._live import waiting_call

DATA = BACKEND_DIR / "data" / "generated" / "disruption_messages.json"
EVAL_DB = BACKEND_DIR / "eval.db"
REPORT_PATH = BACKEND_DIR.parent / "docs" / "parser_eval.md"
NAME_FIELD = {"trainer_absent": "trainer_name", "room_closed": "room_name", "driver_absent": "driver_name",
              "session_cancelled": "course_name"}
MODEL = {"trainer_absent": Trainer, "room_closed": Room, "driver_absent": Driver, "session_cancelled": Course}
HOUR = {"morning": 9, "afternoon": 14, "evening": 18}


@dataclass
class EventScore:
    case: int
    hard: bool
    event_type: str
    type_ok: bool = False
    date_ok: bool = False
    entity_ok: bool = False
    auto_resolved: bool = False
    wrong_auto: bool = False
    needs_confirmation: bool = False
    session_found: bool | None = None
    expected: dict[str, Any] = field(default_factory=dict)
    got: dict[str, Any] | None = None
    status: str = "missing"


@dataclass
class ItemResult:
    case: int
    message: str
    hard: bool
    hint: str | None
    status: str
    tokens: int
    latency_ms: int
    cache_hit: bool
    provider: str | None
    extra_events: int
    scores: list[EventScore]


def expected_keys(db: Session, label: dict[str, Any]) -> set[int]:
    model = MODEL[label["event_type"]]
    name = label[NAME_FIELD[label["event_type"]]]
    return set(db.scalars(select(model.id).where(model.name == name)))


def pair(labels: list[dict], preds: list[ParsedEvent]) -> list[int | None]:
    """For each label, the index of its predicted event: same type first, then any left over."""
    out: list[int | None] = [None] * len(labels)
    used: set[int] = set()
    for same_type in (True, False):
        for li, label in enumerate(labels):
            if out[li] is not None:
                continue
            for pi, p in enumerate(preds):
                if pi not in used and (not same_type or p.event_type == label["event_type"]):
                    out[li] = pi
                    used.add(pi)
                    break
    return out


def score_event(db: Session, item: dict, label: dict, pred: ParsedEvent | None, res: Resolved | None) -> EventScore:
    s = EventScore(case=item["case"], hard=item["hard"], event_type=label["event_type"],
                   expected={k: v for k, v in label.items() if v is not None})
    if pred is None or res is None:
        return s
    s.status = res.status
    s.got = {k: v for k, v in pred.model_dump(mode="json").items() if v is not None and k != "confidence"}
    s.got["resolved_to"] = res.entity.label if res.entity else None
    s.got["status"] = res.status
    s.type_ok = pred.event_type == label["event_type"]
    s.date_ok = (pred.start_date == date.fromisoformat(label["start_date"])
                 and pred.end_date == date.fromisoformat(label["end_date"]))
    keys = expected_keys(db, label)
    if res.entity is not None:
        got_key = res.entity.key
    elif res.match and res.match.candidates:
        got_key = res.match.candidates[0][0].key
    else:
        got_key = None
    s.entity_ok = s.type_ok and got_key in keys
    s.auto_resolved = res.status == "resolved" and res.entity is not None
    s.wrong_auto = s.auto_resolved and not s.entity_ok
    s.needs_confirmation = res.status != "resolved"
    if label["event_type"] == "session_cancelled":
        want_day, want_hour = date.fromisoformat(label["start_date"]), HOUR[label["time_of_day"]]
        sessions = res.sessions + res.session_candidates
        s.session_found = any(datetime.fromisoformat(x["start"]).date() == want_day
                              and datetime.fromisoformat(x["start"]).hour == want_hour for x in sessions)
    return s


def run_item(db: Session, item: dict, call) -> ItemResult:
    today = date.fromisoformat(item["today"])
    now = datetime.combine(today, datetime.min.time())
    set_sim_now(db, now)
    db.commit()
    out = parse_text(db, item["message"], call, today=today)
    resolved = resolve(db, [EventInput.from_dict(e.model_dump(mode="json")) for e in out.events], now)
    labels = item["events"]
    pairs = pair(labels, out.events)
    scores = [score_event(db, item, lab, out.events[pi] if pi is not None else None,
                          resolved[pi] if pi is not None else None) for lab, pi in zip(labels, pairs)]
    return ItemResult(case=item["case"], message=item["message"], hard=item["hard"], hint=item.get("hard_hint"),
                      status=out.status, tokens=out.tokens, latency_ms=out.latency_ms, cache_hit=out.cache_hit,
                      provider=out.provider, extra_events=max(0, len(out.events) - len(labels)), scores=scores)


# ---- report -----------------------------------------------------------------------------------

def rate(xs: list[bool]) -> str:
    return f"{sum(xs) / len(xs):.1%} ({sum(xs)}/{len(xs)})" if xs else "-"


def metrics(results: list[ItemResult]) -> dict[str, str]:
    ev = [s for r in results for s in r.scores]
    sessions = [s.session_found for s in ev if s.session_found is not None]
    live = [r for r in results if not r.cache_hit and r.status == "ok"]
    lat = sorted(r.latency_ms for r in live)
    tokens = [r.tokens for r in results if r.status == "ok"]
    return {
        "Messages": str(len(results)),
        "Labelled events": str(len(ev)),
        "Parser failures": str(sum(r.status != "ok" for r in results)),
        "Event type accuracy": rate([s.type_ok for s in ev]),
        "Date accuracy (start and end exact)": rate([s.date_ok for s in ev]),
        "Entity match accuracy": rate([s.entity_ok for s in ev]),
        "Auto-resolved": rate([s.auto_resolved for s in ev]),
        "Needs confirmation rate": rate([s.needs_confirmation for s in ev]),
        "Wrong auto-resolve rate": rate([s.wrong_auto for s in ev]),
        "Session found (cancellations)": rate(sessions),
        "Extra events": str(sum(r.extra_events for r in results)),
        "Tokens per message (mean)": f"{statistics.mean(tokens):.0f}" if tokens else "-",
        "Latency p50 / p95 (live calls)": (f"{lat[len(lat) // 2] / 1000:.1f} s / "
                                           f"{lat[min(len(lat) - 1, int(len(lat) * 0.95))] / 1000:.1f} s") if lat else "-",
    }


def failures(results: list[ItemResult], n: int = 5) -> list[tuple[ItemResult, EventScore]]:
    bad = [(r, s) for r in results for s in r.scores if not (s.type_ok and s.date_ok and s.entity_ok)]
    bad.sort(key=lambda x: (not x[1].wrong_auto, not x[0].hard, x[0].case))
    return bad[:n]


def report(results: list[ItemResult], providers: str) -> str:
    allm, hard = metrics(results), metrics([r for r in results if r.hard])
    lines = ["# Disruption parser evaluation", "",
             f"Generated by `python -m scripts.parser_eval` with prompt `{prompt_version(*PROMPT)}`, provider "
             f"{providers}. Each message is read with its own \"today\" (Sun 1 Mar 2026) against seed 42. "
             "Targets: entity match accuracy of at least 90% and no wrong auto-resolves.", "",
             "Entity match counts the record the resolver picked, or its top candidate when it asks the trainer "
             "to confirm. A wrong auto-resolve is an event the resolver settled on its own, on the wrong record "
             "(or on a record of the wrong kind).", "",
             "| Metric | All messages | Hard messages |", "|---|---|---|"]
    lines += [f"| {k} | {allm[k]} | {hard[k]} |" for k in allm]
    by_type: dict[str, list[EventScore]] = defaultdict(list)
    for r in results:
        for s in r.scores:
            by_type[s.event_type].append(s)
    lines += ["", "## By event type", "", "| Event type | Events | Type | Dates | Entity | Needs confirmation | Wrong auto |",
              "|---|---|---|---|---|---|---|"]
    for t, ss in sorted(by_type.items()):
        lines.append(f"| {t} | {len(ss)} | {rate([s.type_ok for s in ss])} | {rate([s.date_ok for s in ss])} | "
                     f"{rate([s.entity_ok for s in ss])} | {rate([s.needs_confirmation for s in ss])} | "
                     f"{rate([s.wrong_auto for s in ss])} |")
    lines += ["", "## Hard messages", "", "| Case | Message | Hint | Type | Dates | Entity | Status |", "|---|---|---|---|---|---|---|"]
    for r in results:
        if r.hard:
            for s in r.scores:
                lines.append(f"| {r.case} | {r.message} | {r.hint or ''} | {'yes' if s.type_ok else 'no'} | "
                             f"{'yes' if s.date_ok else 'no'} | {'yes' if s.entity_ok else 'no'} | {s.status} |")
    fails = failures(results)
    lines += ["", f"## Example failures ({len(fails)})", ""]
    if not fails:
        lines.append("None: every labelled event had the right type, dates and record.")
    for r, s in fails:
        lines += [f"**Case {r.case}{' (hard)' if r.hard else ''}:** \"{r.message}\"", "",
                  f"- Expected: `{json.dumps(s.expected)}`", f"- Got: `{json.dumps(s.got)}`",
                  f"- Type {'ok' if s.type_ok else 'wrong'}, dates {'ok' if s.date_ok else 'wrong'}, entity "
                  f"{'ok' if s.entity_ok else 'wrong'}{', wrong auto-resolve' if s.wrong_auto else ''}.", ""]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--limit", type=int, default=0, help="only the first N messages")
    ap.add_argument("--no-wait", action="store_true", help="do not wait for Groq's per-minute budget")
    ap.add_argument("--no-write", action="store_true")
    args = ap.parse_args(argv)
    settings = get_settings()
    if not settings.GROQ_API_KEY:
        print("GROQ_API_KEY is not set in .env, so this evaluation cannot run.")
        return 2
    data = json.loads(DATA.read_text(encoding="utf-8"))
    items = data["items"][: args.limit or None]

    engine = make_engine(f"sqlite:///{EVAL_DB.as_posix()}")
    Base.metadata.create_all(engine)
    ensure_columns(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    router = LLMRouter(build_providers(settings), factory, settings)
    call = waiting_call(router, not args.no_wait)
    results: list[ItemResult] = []
    with factory() as db:
        seed_database(db, data["seed"], reset=True)       # keeps llm_calls and llm_cache
        db.commit()
        router.budget.rebuild_from_db(db)
        started = time.perf_counter()
        for i, item in enumerate(items, 1):
            r = run_item(db, item, call)
            results.append(r)
            ok = all(s.type_ok and s.date_ok and s.entity_ok for s in r.scores)
            print(f"[{i}/{len(items)}] case {r.case}: {'ok ' if ok else 'BAD'} {r.provider or r.status} "
                  f"{r.tokens} tok{' (cache)' if r.cache_hit else ''} | {r.message[:70]}", flush=True)
    engine.dispose()
    providers = ", ".join(sorted({r.provider for r in results if r.provider})) or "none"
    text = report(results, providers)
    print(text)
    print(f"Run time {time.perf_counter() - started:.0f} s")
    if not args.no_write:
        REPORT_PATH.write_text(text, encoding="utf-8")
        print(f"Wrote {REPORT_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
