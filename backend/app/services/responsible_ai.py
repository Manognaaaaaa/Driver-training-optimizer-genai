"""Responsible AI metrics (Phase 12): hallucination, quality, privacy and reliability numbers in one place.

Every metric has a value, a target, a status (green | amber | red | no_data) and the count it rests on.
Targets live in TARGETS. Sources:
- strategist: strategy_specs (schema validity, duplicates) and run traces (round-2 replacements)
- solver vs checker: plans the solver returned as feasible that check_plan then refused (target 0)
- parser: docs/parser_eval.md (offline, labelled set) and live typed disruptions
- explainer: alert.details["message"]["grounding"]; reminders: reminders.source
- leakage: every stored prompt preview scanned for ids, employee codes, names and nationality
- reliability: llm_calls by provider and task, failures, cache hits, tokens per alert
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import BACKEND_DIR
from app.models import Alert, AuditLog, DisruptionEvent, Driver, LLMCall, Plan, PlannerRun, Reminder, StrategySpec, Trainer
from app.simulator import rules

PROMPTS_DIR = BACKEND_DIR / "app" / "llm" / "prompts"
PARSER_EVAL = BACKEND_DIR.parent / "docs" / "parser_eval.md"

# ---- leakage scan --------------------------------------------------------------------------------

CODE_RE = re.compile(r"\bD\d{4}\b")
ID_KEY_RE = re.compile(r'"(id|[a-z_]+_ids?)"\s*:')
# Country and demonym words; the bare word "nationality" is allowed (prompts say "never mention it").
NATIONALITY_VALUES = tuple(w for w in rules.NATIONALITY_WORDS if w not in ("nationality", "nationalities"))
# Where full names are not allowed. The parser reads the trainer's own words, which may name people;
# reminders carry first names only, so a full driver name there is a leak too.
NO_TRAINER_NAMES = {"strategist", "reviewer"}
DRIVER_NAMES_ALLOWED = {"parser"}


@dataclass(frozen=True)
class Vocabulary:
    nationalities: tuple[str, ...]
    driver_names: tuple[str, ...]
    trainer_names: tuple[str, ...]


def vocabulary(db: Session | None) -> Vocabulary:
    nats = set(NATIONALITY_VALUES)
    drivers: tuple[str, ...] = ()
    trainers: tuple[str, ...] = tuple(rules.TRAINER_NAMES)
    if db is not None:
        nats |= {n.lower() for n in db.scalars(select(Driver.nationality).distinct())}
        drivers = tuple(db.scalars(select(Driver.name)))
        trainers = tuple(set(trainers) | set(db.scalars(select(Trainer.name))))
    return Vocabulary(tuple(sorted(nats)), drivers, trainers)


def scan_text(text: str, task: str, vocab: Vocabulary) -> list[str]:
    """What this prompt text leaks. Empty means clean."""
    issues = []
    low = text.lower()
    for word in vocab.nationalities:
        if re.search(rf"\b{re.escape(word)}\b", low):
            issues.append(f"nationality: {word}")
    if CODE_RE.search(text):
        issues.append("employee code")
    if task != "synth" and ID_KEY_RE.search(text):
        issues.append("id field")
    if task not in DRIVER_NAMES_ALLOWED:
        hit = next((n for n in vocab.driver_names if n in text), None)
        if hit:
            issues.append("driver full name")
    if task in NO_TRAINER_NAMES:
        hit = next((n for n in vocab.trainer_names if n in text), None)
        if hit:
            issues.append("trainer name")
    return issues


def scan_templates(vocab: Vocabulary, prompts_dir: Path = PROMPTS_DIR) -> dict[str, list[str]]:
    """Prompt template files that mention a nationality value or an employee code."""
    out = {}
    for p in sorted(prompts_dir.glob("*.txt")):
        text = p.read_text(encoding="utf-8")
        issues = [i for i in scan_text(text, "synth", Vocabulary(vocab.nationalities, (), ())) if i != "id field"]
        if issues:
            out[p.name] = issues
    return out


def scan_stored_prompts(db: Session, vocab: Vocabulary | None = None) -> dict[str, Any]:
    vocab = vocab or vocabulary(db)
    leaks = []
    n = 0
    for cid, task, preview in db.execute(select(LLMCall.id, LLMCall.task, LLMCall.prompt_preview)
                                         .where(LLMCall.prompt_preview.is_not(None))):
        n += 1
        issues = scan_text(preview, task, vocab)
        if issues:
            leaks.append({"call_id": cid, "task": task, "issues": issues})
    return {"scanned": n, "leaks": leaks}


# ---- metric helpers ------------------------------------------------------------------------------

# name: (target, direction, amber margin). direction "min": value >= target is green; "max": value <= target.
TARGETS: dict[str, tuple[float, str, float]] = {
    "spec_validity": (0.95, "min", 0.15),
    "spec_duplicates": (0.10, "max", 0.15),
    "refine_replacements": (0.60, "max", 0.20),
    "solver_checker_disagreements": (0, "max", 0),
    "parser_entity_accuracy": (0.90, "min", 0.05),
    "parser_wrong_auto_resolve": (0.0, "max", 0.02),
    "parser_needs_confirmation": (0.25, "max", 0.15),
    "parser_rejections": (0.10, "max", 0.10),
    "explainer_first_try": (0.80, "min", 0.20),
    "explainer_retry": (0.20, "max", 0.20),
    "explainer_template": (0.10, "max", 0.20),
    "reminder_first_try": (0.90, "min", 0.20),
    "reminder_template": (0.10, "max", 0.20),
    "prompt_leaks": (0, "max", 0),
    "template_leaks": (0, "max", 0),
    "fairness_flags": (0, "max", 1),
    "llm_failure_rate": (0.05, "max", 0.10),
    "cache_hit_rate": (0.10, "min", 0.10),
    "tokens_per_alert": (40000, "max", 20000),
}


def status_of(name: str, value: float | None) -> str:
    if value is None:
        return "no_data"
    target, direction, margin = TARGETS[name]
    if direction == "min":
        return "green" if value >= target else "amber" if value >= target - margin else "red"
    return "green" if value <= target else "amber" if value <= target + margin else "red"


def metric(name: str, label: str, value: float | None, n: int | None, unit: str = "rate",
           note: str | None = None, link: str | None = None) -> dict[str, Any]:
    target, direction, _ = TARGETS[name]
    return {"key": name, "label": label, "value": None if value is None else round(value, 4), "n": n, "unit": unit,
            "target": target, "direction": direction, "status": status_of(name, value), "note": note, "link": link}


def rate(part: int, whole: int) -> float | None:
    return part / whole if whole else None


# ---- the metrics ---------------------------------------------------------------------------------

def strategist_metrics(db: Session) -> list[dict[str, Any]]:
    llm = db.execute(select(StrategySpec.round, StrategySpec.is_valid, StrategySpec.is_duplicate,
                            StrategySpec.status).where(StrategySpec.source == "llm")).all()
    valid = sum(1 for r in llm if r.is_valid)
    dup = sum(1 for r in llm if r.is_duplicate)
    # refine round: of the round-1 specs that were solved, how many did the strategist replace or drop
    solved_r1 = [r for r in llm if r.round == 1 and r.is_valid and not r.is_duplicate]
    active = len(solved_r1)
    replaced = sum(1 for r in solved_r1 if r.status in ("replaced", "dropped"))
    fallback_runs = db.scalar(select(func.count(func.distinct(StrategySpec.run_id))).where(
        StrategySpec.source == "fallback")) or 0
    note = f"{fallback_runs} runs used the rule-based strategies (no LLM available)" if fallback_runs else None
    return [
        metric("spec_validity", "Strategy specs that pass the schema", rate(valid, len(llm)), len(llm), note=note,
               link="/audit-log?action=planner_run_finished"),
        metric("spec_duplicates", "Near-duplicate strategy specs", rate(dup, valid), valid),
        metric("refine_replacements", "Specs replaced in the refine round", rate(replaced, active), active),
    ]


def solver_checker(db: Session) -> list[dict[str, Any]]:
    # result.finish(): a solver plan the checker refuses is dropped and stored with status "invalid"
    statuses = [(st or {}).get("status") for (st,) in db.execute(select(Plan.solver_stats).where(Plan.source == "solver"))]
    produced = [x for x in statuses if x in ("ok", "invalid")]
    bad = sum(1 for x in produced if x == "invalid")
    feasible = produced
    return [metric("solver_checker_disagreements", "Solver plans the constraint checker refused", bad if feasible else None,
                   len(feasible), unit="count", link="/alerts")]


def parser_eval_numbers(path: Path = PARSER_EVAL) -> dict[str, Any]:
    """The offline accuracies from the committed parser evaluation report (all-messages column)."""
    if not path.is_file():
        return {}
    text = path.read_text(encoding="utf-8")
    out: dict[str, Any] = {}
    for label, key in (("Entity match accuracy", "entity"), ("Wrong auto-resolve rate", "wrong_auto"),
                       ("Event type accuracy", "type"), ("Date accuracy (start and end exact)", "date"),
                       ("Labelled events", "events")):
        m = re.search(rf"^\| {re.escape(label)} \| ([^|]+)\|", text, re.M)
        if not m:
            continue
        cell = m.group(1).strip()
        pct = re.match(r"([\d.]+)%", cell)
        out[key] = float(pct.group(1)) / 100 if pct else int(cell) if cell.isdigit() else cell
    m = re.search(r"prompt `([^`]+)`", text)
    out["prompt"] = m.group(1) if m else None
    return out


def parser_metrics(db: Session) -> list[dict[str, Any]]:
    ev = parser_eval_numbers()
    n_eval = ev.get("events") if isinstance(ev.get("events"), int) else None
    statuses = [s for (d,) in db.execute(select(AuditLog.details).where(AuditLog.action == "disruption_parsed"))
                for s in (d or {}).get("statuses", [])]
    typed = db.execute(select(DisruptionEvent.status).where(DisruptionEvent.source == "typed")).scalars().all()
    rejected = sum(1 for s in typed if s == "rejected")
    note = f"from docs/parser_eval.md ({ev.get('prompt')})" if ev else "run scripts/parser_eval.py to measure"
    return [
        metric("parser_entity_accuracy", "Parser entity match accuracy (labelled set)", ev.get("entity"), n_eval,
               note=note),
        metric("parser_wrong_auto_resolve", "Parser wrong auto-resolves (labelled set)", ev.get("wrong_auto"), n_eval,
               note=note),
        metric("parser_needs_confirmation", "Typed events that needed a trainer to confirm",
               rate(sum(1 for s in statuses if s == "needs_confirmation"), len(statuses)), len(statuses),
               link="/disruptions"),
        metric("parser_rejections", "Parsed messages a trainer rejected", rate(rejected, len(typed)), len(typed),
               link="/disruptions"),
    ]


def explainer_metrics(db: Session) -> list[dict[str, Any]]:
    first = retry = template = 0
    for (details,) in db.execute(select(Alert.details)):
        msg = (details or {}).get("message") or {}
        g = msg.get("grounding")
        if not g:
            continue
        if msg.get("source") == "template":
            template += 1
        elif (g.get("attempts") or 1) > 1:
            retry += 1
        else:
            first += 1
    n = first + retry + template
    t_rows = db.execute(select(Reminder.source, func.count()).where(Reminder.group == "treatment",
                                                                    Reminder.source.is_not(None))
                        .group_by(Reminder.source)).all()
    by = dict(t_rows)
    rn = sum(by.values())
    return [
        metric("explainer_first_try", "Alert messages grounded on the first try", rate(first, n), n, link="/alerts"),
        metric("explainer_retry", "Alert messages that needed a retry", rate(retry, n), n),
        metric("explainer_template", "Alert messages that fell back to the template", rate(template, n), n),
        metric("reminder_first_try", "Reminders written by the AI and grounded", rate(by.get("llm", 0), rn), rn,
               link="/reminders"),
        metric("reminder_template", "Reminders that fell back to the template", rate(by.get("template", 0), rn), rn,
               link="/reminders"),
    ]


def leakage_metrics(db: Session) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    vocab = vocabulary(db)
    stored = scan_stored_prompts(db, vocab)
    templates = scan_templates(vocab)
    tasks = Counter(leak["task"] for leak in stored["leaks"])
    return [
        metric("prompt_leaks", "Stored prompts with ids, codes, names or nationality", len(stored["leaks"]),
               stored["scanned"], unit="count",
               note=("by task: " + ", ".join(f"{k} {v}" for k, v in tasks.items())) if tasks else
               "each call keeps a 200-character preview; tests scan the full prompts", link="/llm-usage"),
        metric("template_leaks", "Prompt templates that mention a nationality or code", len(templates),
               len(list(PROMPTS_DIR.glob("*.txt"))), unit="count"),
    ], {"stored": stored["leaks"][:20], "templates": templates}


def fairness_metrics(db: Session) -> list[dict[str, Any]]:
    from app.services.fairness import evaluate
    s = evaluate(db, "approved")
    return [metric("fairness_flags", "Groups above 1.25x burden in approved plans",
                   len(s["flagged"]) if s["n_plans"] else None, s["n_plans"], unit="count",
                   note=(f"highest: {s['worst']['group']} {s['worst']['ratio']:.2f}x" if s["worst"] else None),
                   link="/fairness")]


def reliability(db: Session) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    rows = db.execute(select(LLMCall.task, LLMCall.provider, LLMCall.status, LLMCall.cache_hit,
                             LLMCall.input_tokens + LLMCall.output_tokens, LLMCall.related_type,
                             LLMCall.related_id)).all()
    n = len(rows)
    failed = sum(1 for r in rows if r.status != "ok")
    cached = sum(1 for r in rows if r.cache_hit)
    by_provider = Counter(r.provider for r in rows)
    by_task = Counter(r.task for r in rows)
    by_status = Counter(r.status for r in rows)
    runs = dict(db.execute(select(PlannerRun.id, PlannerRun.alert_id)).all())
    per_alert: dict[int, int] = defaultdict(int)
    for r in rows:
        if r.related_type == "planner_run" and r.related_id in runs:
            per_alert[runs[r.related_id]] += r[4]
        elif r.related_type == "alert" and r.related_id:
            per_alert[r.related_id] += r[4]
    tpa = sum(per_alert.values()) / len(per_alert) if per_alert else None
    return [
        metric("llm_failure_rate", "LLM calls that failed or fell back", rate(failed, n), n, link="/llm-usage"),
        metric("cache_hit_rate", "LLM calls answered from the cache", rate(cached, n), n, link="/llm-usage"),
        metric("tokens_per_alert", "Tokens per alert (planner and explainer)", tpa, len(per_alert), unit="tokens",
               link="/llm-usage"),
    ], {"by_provider": dict(by_provider), "by_task": dict(by_task), "by_status": dict(by_status), "calls": n}


def metrics(db: Session) -> dict[str, Any]:
    leak, leak_detail = leakage_metrics(db)
    rel, rel_detail = reliability(db)
    groups = [
        {"key": "fairness", "title": "Fairness", "metrics": fairness_metrics(db)},
        {"key": "strategist", "title": "Strategist agent", "metrics": strategist_metrics(db)},
        {"key": "solver", "title": "Solver vs constraint checker", "metrics": solver_checker(db)},
        {"key": "parser", "title": "Disruption parser", "metrics": parser_metrics(db)},
        {"key": "grounding", "title": "Explainer and reminders", "metrics": explainer_metrics(db)},
        {"key": "privacy", "title": "Privacy (prompt leakage)", "metrics": leak},
        {"key": "reliability", "title": "LLM reliability", "metrics": rel},
    ]
    all_m = [m for g in groups for m in g["metrics"]]
    counts = Counter(m["status"] for m in all_m)
    return {"groups": groups, "status_counts": {k: counts.get(k, 0) for k in ("green", "amber", "red", "no_data")},
            "leakage": leak_detail, "llm": rel_detail}
