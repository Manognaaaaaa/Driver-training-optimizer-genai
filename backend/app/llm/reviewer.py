"""Optional reviewer agent (Phase 12, task "reviewer"), off unless REVIEWER_ENABLED=true.

After round 1 is solved, the provisional top 3 (the same Pareto ranking the trainer would see) go to a
second LLM with a fact sheet: counts, scores and fairness ratios by shift and depot. Nationality ratios are
reduced to one bare number with no group names, so nationality never reaches a prompt (rule 3). No ids or
names are sent (rule 2).

The reviewer returns flags and may send the set back: its note then goes into the strategist's refine
round (prompt strategist_refine_v3). The reviewer never changes a plan itself, and if it fails the run goes
on as if it were off.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from sqlalchemy.orm import Session

from app.config import get_settings
from app.llm.base import ChatMessage, LLMError, LLMRequest, LLMResult
from app.llm.prompts import load_prompt, prompt_version
from app.llm.schemas import ReviewerReply
from app.models import Alert, PlannerRun
from app.models import Plan as PlanRow
from app.services import audit
from app.services.fairness import plan_ratios
from app.services.ranking import candidate_of, select_top

TASK = "reviewer"
PROMPT = ("reviewer", 1)
TEMPERATURE = 0.2
MAX_TOKENS = 1500
SITUATION_KEYS = ("course", "target", "attended", "gap", "forecast")


def enabled() -> bool:
    return get_settings().REVIEWER_ENABLED


def provisional_top(plans: list[PlanRow]) -> list[tuple[int, str, PlanRow]]:
    """(rank, tag, plan) for the plans ranking would pick from these, best first."""
    ok = [p for p in plans if p.is_valid and p.actions and p.status == "proposed"]
    by_id = {p.id: p for p in ok}
    return [(pk.rank, pk.tag, by_id[pk.candidate.id]) for pk in select_top([candidate_of(p) for p in ok]).picks]


def fact_sheet(db: Session, alert: Alert, digest: dict[str, Any], top: list[tuple[int, str, PlanRow]],
               now) -> dict[str, Any]:
    rows = []
    for rank, tag, p in top:
        sc = p.scores or {}
        fair = plan_ratios(db, p, alert.course_id, now)
        rows.append({"rank": rank, "tag": tag, "gain": round(sc.get("expected_gain", 0), 1),
                     "p_hit_after": round(sc.get("p_hit_after", 0), 2), "moves": sc.get("n_moves", 0),
                     "enrolls": sc.get("n_enrolls", 0), "new_sessions": sc.get("n_new_sessions", 0),
                     "burden": fair["burden"], "shift": fair["shift"], "depot": fair["depot"],
                     "max_other_group_ratio": fair["max_other_group_ratio"]})
    return {"situation": {k: digest[k] for k in SITUATION_KEYS if k in digest}, "plans": rows}


def review(db: Session, run: PlannerRun, alert: Alert, digest: dict[str, Any], plans: list[PlanRow], now,
           call: Callable[[LLMRequest], LLMResult], compact: Callable[[Any], str]) -> dict[str, Any] | None:
    """Ask the reviewer about the provisional top 3. Returns the record for run.details["reviewer"],
    or None when there is nothing to review."""
    top = provisional_top(plans)
    if not top:
        return None
    sheet = fact_sheet(db, alert, digest, top, now)
    name, version = PROMPT
    request = LLMRequest(
        task=TASK, messages=[ChatMessage(role="system", content=load_prompt(name, version)),
                             ChatMessage(role="user", content=compact(sheet))],
        response_schema=ReviewerReply, prompt_version=prompt_version(name, version), temperature=TEMPERATURE,
        max_tokens=MAX_TOKENS, cache_policy="use", sample_nonce=f"run:{run.id}",
        related_type="planner_run", related_id=run.id)
    record: dict[str, Any] = {"provisional": [{"rank": r, "tag": t, "plan_id": p.id} for r, t, p in top],
                              "prompt_version": request.prompt_version}
    try:
        result = call(request)
    except LLMError as exc:
        record.update(ok=False, error=str(exc)[:300], flags=[], send_back=False, note="", tokens=0)
        audit.record(db, "reviewer_done", "planner_run", run.id, actor="system", ok=False, error=record["error"])
        return record
    reply: ReviewerReply = result.parsed
    note = reply.note.strip()
    record.update(ok=True, flags=[f.model_dump() for f in reply.flags], send_back=bool(reply.send_back and note),
                  note=note, tokens=result.input_tokens + result.output_tokens, provider=result.provider)
    audit.record(db, "reviewer_done", "planner_run", run.id, actor="agent", flags=len(reply.flags),
                 high=sum(1 for f in reply.flags if f.severity == "high"), send_back=record["send_back"],
                 tokens=record["tokens"])
    return record


def changed_outcome(record: dict[str, Any], final_plan_ids: list[int]) -> bool:
    """True when the plans the trainer finally sees differ from the reviewer's provisional top 3."""
    return [x["plan_id"] for x in record.get("provisional", [])] != list(final_plan_ids)
