"""What the solver and greedy return, and how a set of choices becomes a checked Plan.

Plan order is always: add_session actions, then moves, then enrolls. Moves into an existing session only
use seats that were free before the plan (the model enforces it), so any order of moves passes the
checker's capacity rule, and enrolls come last so they can use seats the moves freed.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from app.models import Alert
from app.schemas.plan import AddSession, CheckResult, EnrollDriver, MoveDriver, Plan
from app.services.constraints import check_plan
from app.services.ranking import score_plan
from app.solver.candidates import Candidates, Option, Pair
from app.solver.showup import ShowUpModel


@dataclass
class SolverResult:
    plan: Plan
    status: str                    # ok | no_improvement | no_candidates | infeasible | invalid
    reason: str | None
    stats: dict[str, Any]
    scores: dict[str, Any]
    check: CheckResult
    solver_gain: float = 0.0       # the solver's own expected gain, for the cross-check with scores
    extra: dict[str, Any] = field(default_factory=dict)

    def summary(self) -> dict[str, Any]:
        return {"status": self.status, "reason": self.reason, "stats": self.stats, "scores": self.scores,
                "valid": self.check.is_valid if self.plan.actions else None}


def build_plan(c: Candidates, alert: Alert | int, opened: list[tuple[Option, int]], chosen: list[Pair]) -> Plan:
    """alert: the alert or its id. opened: (candidate option, capacity). chosen: the pairs picked."""
    alert_id = alert if isinstance(alert, int) else alert.id
    temp = {}
    actions: list = []
    for i, (opt, cap) in enumerate(sorted(opened, key=lambda oc: (oc[0].start, str(oc[0].ref))), start=1):
        temp[opt.ref] = f"new:{i}"
        actions.append(AddSession(temp_ref=temp[opt.ref], course_id=c.course_id, trainer_id=opt.trainer_id,
                                  room_id=opt.room_id, start=opt.start, end=opt.end, capacity=cap))
    order = sorted(chosen, key=lambda p: (p.kind != "move", str(p.ref), p.driver_id))
    for p in order:
        ref = temp.get(p.ref, p.ref)
        if p.kind == "move":
            actions.append(MoveDriver(driver_id=p.driver_id, from_session_id=p.from_ref, to_session_ref=ref))
        else:
            actions.append(EnrollDriver(driver_id=p.driver_id, session_ref=ref))
    return Plan(course_id=c.course_id, alert_id=alert_id, actions=actions)


def finish(db: Session, alert: Alert, c: Candidates, plan: Plan, status: str, reason: str | None,
           stats: dict[str, Any], showup: ShowUpModel, solver_gain: float = 0.0) -> SolverResult:
    """Check the plan with the checker (rule 4) and score it independently."""
    check = check_plan(db, plan, c.now)
    if plan.actions and not check.is_valid:
        bad = plan
        plan = Plan(course_id=c.course_id, alert_id=alert.id, actions=[])
        return SolverResult(plan, "invalid", "The plan failed the constraint check and was dropped.", stats,
                            score_plan(db, alert, plan, c.now, showup).model_dump(), check, solver_gain,
                            {"rejected_actions": [a.model_dump(mode="json") for a in bad.actions]})
    # An empty plan keeps the checker's EMPTY_PLAN answer: the status and reason say why it is empty.
    scores = score_plan(db, alert, plan, c.now, showup).model_dump()
    return SolverResult(plan, status, reason, stats, scores, check, solver_gain)
