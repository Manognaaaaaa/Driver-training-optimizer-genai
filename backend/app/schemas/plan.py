"""The Plan schema: the only shape a schedule change can take, from the solver, the LLM path or a person.

A plan is a list of actions for one course:
- enroll_driver: book a driver on a session
- move_driver: move a driver's booking from one session to another
- add_session: create a new session, named by a temp ref "new:1" to "new:4" that later actions can use

`session_ref` is an existing session id (int) or a temp ref (str). Temp refs are checked by the
constraint checker (BAD_TEMP_REF), not here, so a bad one gets a clear violation.

Also here: Violation and CheckResult (the checker's answer) and every violation code with its category.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, ValidationError

from app.simulator import rules

CATEGORIES = ("hallucination", "availability", "shift", "rest", "capacity", "trainer", "room", "schedule", "schema")

# Every violation code and its category. docs/constraint_rules.md explains each one.
CODE_CATEGORY: dict[str, str] = {
    # hallucination: ids that do not exist
    "UNKNOWN_DRIVER": "hallucination",
    "UNKNOWN_SESSION": "hallucination",
    "UNKNOWN_TRAINER": "hallucination",
    "UNKNOWN_ROOM": "hallucination",
    "UNKNOWN_COURSE": "hallucination",
    # availability: the driver cannot take this seat
    "INACTIVE_DRIVER": "availability",
    "DRIVER_NOT_ELIGIBLE": "availability",
    "DRIVER_ABSENT": "availability",
    "ALREADY_COMPLETED": "availability",
    "ALREADY_BOOKED_COURSE": "availability",
    "DRIVER_DOUBLE_BOOKED": "availability",
    "MOVE_NOT_BOOKED": "availability",
    # shift
    "DRIVER_ON_SHIFT": "shift",
    "NIGHT_SHIFT_MORNING": "shift",
    # rest
    "MAX_SESSIONS_PER_DAY": "rest",
    "MIN_REST_GAP": "rest",
    # capacity
    "OVER_CAPACITY": "capacity",
    "NEW_SESSION_TOO_SMALL": "capacity",
    # trainer
    "TRAINER_INACTIVE": "trainer",
    "TRAINER_NOT_QUALIFIED": "trainer",
    "TRAINER_DOUBLE_BOOKED": "trainer",
    "TRAINER_WEEKLY_LOAD": "trainer",
    "TRAINER_UNAVAILABLE": "trainer",
    # room
    "ROOM_DOUBLE_BOOKED": "room",
    "ROOM_CAPACITY": "room",
    "ROOM_CLOSED": "room",
    # schedule
    "SESSION_NOT_SCHEDULED": "schedule",
    "SESSION_IN_PAST": "schedule",
    "LEAD_TIME": "schedule",
    "WRONG_COURSE": "schedule",
    "OFF_GRID_SLOT": "schedule",
    "BAD_DURATION": "schedule",
    # schema and plan level
    "BAD_TEMP_REF": "schema",
    "TOO_MANY_ACTIONS": "schema",
    "DUPLICATE_ACTION": "schema",
    "EMPTY_PLAN": "schema",
    "SCHEMA_ERROR": "schema",
}
ALL_CODES: tuple[str, ...] = tuple(CODE_CATEGORY)

SessionRef = int | str


class EnrollDriver(BaseModel):
    type: Literal["enroll_driver"] = "enroll_driver"
    driver_id: int
    session_ref: SessionRef


class MoveDriver(BaseModel):
    type: Literal["move_driver"] = "move_driver"
    driver_id: int
    from_session_id: int
    to_session_ref: SessionRef


class AddSession(BaseModel):
    type: Literal["add_session"] = "add_session"
    temp_ref: str
    course_id: int
    trainer_id: int
    room_id: int
    start: datetime
    end: datetime
    capacity: int = Field(ge=1)


Action = Annotated[EnrollDriver | MoveDriver | AddSession, Field(discriminator="type")]


class Plan(BaseModel):
    course_id: int
    alert_id: int | None = None
    actions: list[Action] = Field(default_factory=list, max_length=rules.MAX_PLAN_ACTIONS)


class Violation(BaseModel):
    code: str
    category: str
    message: str
    action_index: int | None = None
    entity_type: str | None = None   # driver | session | trainer | room | course | plan
    entity_id: int | str | None = None


class CheckResult(BaseModel):
    is_valid: bool
    violations: list[Violation]
    summary: dict[str, int]          # violations per category, only categories that have any


def violation(code: str, message: str, action_index: int | None = None, entity_type: str | None = None,
              entity_id: int | str | None = None) -> Violation:
    return Violation(code=code, category=CODE_CATEGORY[code], message=message, action_index=action_index,
                     entity_type=entity_type, entity_id=entity_id)


def _schema_violation(err: dict[str, Any]) -> Violation:
    loc = tuple(err.get("loc", ()))
    index = loc[1] if len(loc) > 1 and loc[0] == "actions" and isinstance(loc[1], int) else None
    if err.get("type") == "too_long" and loc == ("actions",):
        return violation("TOO_MANY_ACTIONS", f"A plan can have at most {rules.MAX_PLAN_ACTIONS} actions.",
                         entity_type="plan")
    where = ".".join(str(p) for p in loc) or "plan"
    return violation("SCHEMA_ERROR", f"{where}: {err.get('msg')}", action_index=index, entity_type="plan")


def parse_plan(raw: Any) -> Plan | list[Violation]:
    """A Plan, or one violation per schema error."""
    if isinstance(raw, Plan):
        return raw
    try:
        return Plan.model_validate(raw)
    except ValidationError as exc:
        return [_schema_violation(e) for e in exc.errors()]
