"""Pydantic schemas for every LLM reply. Each task validates its JSON against one of these.

Later phases add their schemas here (strategy specs, parsed disruptions, alert text, ...).
"""

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator


class SmokeTestReply(BaseModel):
    ok: bool
    echo: str


# ---- Phase 2: synthetic text (task "synth") ---------------------------------------------------

ABSENCE_CATEGORIES = ("health", "family", "work", "transport", "other")


class AbsenceReasonItem(BaseModel):
    text: str = Field(min_length=3, max_length=160)
    category: Literal["health", "family", "work", "transport", "other"]


class AbsenceReasonsReply(BaseModel):
    items: list[AbsenceReasonItem] = Field(min_length=1)


class DriverNoteItem(BaseModel):
    index: int
    note: str = Field(min_length=5, max_length=300)


class DriverNotesReply(BaseModel):
    items: list[DriverNoteItem] = Field(min_length=1)


class DisruptionMessageItem(BaseModel):
    case: int
    message: str = Field(min_length=5, max_length=600)


class DisruptionMessagesReply(BaseModel):
    items: list[DisruptionMessageItem] = Field(min_length=1)


# ---- Phase 6/7: strategy specs (task "strategist") ----------------------------------------------
# The strategist proposes what kind of plan to try. The solver turns each spec into an exact plan.

Lever = Literal["fill_free_seats", "move_to_fitting_shift_slot", "add_sessions", "larger_sessions",
                "prefer_high_show_up", "use_evening_slots"]
Priority = Literal["unbooked_first", "high_show_up_first", "earliest_session_first", "spread_depots",
                   "spread_shifts"]
TargetShift = Literal["any", "day", "night", "rotating"]
LEVERS: tuple[str, ...] = Lever.__args__
PRIORITIES: tuple[str, ...] = Priority.__args__


class Weights(BaseModel):
    gap_closed: float = Field(ge=0, le=1)
    p_hit: float = Field(ge=0, le=1)
    changes: float = Field(ge=0, le=1)
    trainer_load: float = Field(ge=0, le=1)
    fairness: float = Field(ge=0, le=1)

    @model_validator(mode="after")
    def _not_all_zero(self) -> "Weights":
        if self.total() <= 0:
            raise ValueError("at least one weight must be above 0")
        return self

    def total(self) -> float:
        return self.gap_closed + self.p_hit + self.changes + self.trainer_load + self.fairness

    def normalised(self) -> "Weights":
        """The same weights scaled to sum to 1 (the solver uses these)."""
        t = self.total()
        return Weights(**{k: v / t for k, v in self.model_dump().items()})


class Caps(BaseModel):
    max_new_sessions: int = Field(ge=0, le=4)
    max_moves_per_driver: int = Field(ge=0, le=1)
    max_group_share: float = Field(ge=0.3, le=1.0)


class StrategySpec(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    levers: list[Lever] = Field(min_length=1)
    priority: list[Priority] = Field(default_factory=list)
    target_shift: TargetShift = "any"
    weights: Weights
    caps: Caps
    rationale: str = Field(default="", max_length=300)

    @model_validator(mode="after")
    def _no_duplicates(self) -> "StrategySpec":
        if len(set(self.levers)) != len(self.levers):
            raise ValueError("levers must not repeat")
        if len(set(self.priority)) != len(self.priority):
            raise ValueError("priority must not repeat")
        return self


# ---- strategist replies (Phase 7) ------------------------------------------------------------
# Specs arrive as loose dicts so one bad spec never fails the whole call: each one is validated
# with StrategySpec on its own, and invalid ones are stored and dropped.

class StrategiesReply(BaseModel):
    strategies: list[dict[str, Any]] = Field(min_length=1, max_length=10)


class RefineReply(BaseModel):
    keep: list[str] = Field(default_factory=list, max_length=10)
    replace: list[dict[str, Any]] = Field(default_factory=list, max_length=10)


# ---- disruption parser (Phase 8, task "parser") ----------------------------------------------

DISRUPTION_EVENT_TYPES = ("trainer_absent", "room_closed", "session_cancelled", "driver_absent", "other")
TIMES_OF_DAY = ("morning", "afternoon", "evening", "all_day")


class ParsedEvent(BaseModel):
    event_type: Literal["trainer_absent", "room_closed", "session_cancelled", "driver_absent", "other"]
    trainer_name: str | None = Field(default=None, max_length=80)
    room_name: str | None = Field(default=None, max_length=80)
    course_name: str | None = Field(default=None, max_length=80)
    driver_name: str | None = Field(default=None, max_length=80)
    start_date: date | None = None
    end_date: date | None = None
    time_of_day: Literal["morning", "afternoon", "evening", "all_day"] | None = None
    confidence: float = Field(default=0.5, ge=0, le=1)
    note: str | None = Field(default=None, max_length=200)

    @model_validator(mode="before")
    @classmethod
    def _blank_to_none(cls, data: Any) -> Any:
        if isinstance(data, dict):
            data = {k: (None if isinstance(v, str) and v.strip().lower() in ("", "null", "none") else v)
                    for k, v in data.items()}
        return data

    @model_validator(mode="after")
    def _dates_in_order(self) -> "ParsedEvent":
        if self.start_date and not self.end_date:
            self.end_date = self.start_date
        if self.end_date and not self.start_date:
            self.start_date = self.end_date
        if self.start_date and self.end_date and self.end_date < self.start_date:
            self.start_date, self.end_date = self.end_date, self.start_date
        return self


class ParsedDisruption(BaseModel):
    events: list[ParsedEvent] = Field(min_length=1, max_length=3)


# ---- explainer (Phase 9, task "explainer") ------------------------------------------------------
# The alert text a trainer reads. Every number and name in it is checked against the fact sheet in code.

class ExplainerPlan(BaseModel):
    plan_rank: int = Field(ge=1, le=3)
    headline: str = Field(min_length=3, max_length=90)
    tradeoff: str = Field(min_length=3, max_length=140)


class ExplainerReply(BaseModel):
    title: str = Field(min_length=3, max_length=80)
    summary: str = Field(min_length=10, max_length=300)
    bullets: list[str] = Field(default_factory=list, max_length=4)
    plans: list[ExplainerPlan] = Field(min_length=1, max_length=3)

    @model_validator(mode="after")
    def _short_bullets(self) -> "ExplainerReply":
        if any(len(b) > 160 for b in self.bullets):
            raise ValueError("each bullet must be at most 160 characters")
        return self


# ---- driver reminders (Phase 10, task "reminders") ----------------------------------------------
# Keys are indexes code assigns per batch, never database ids. Length and grounding are checked in code,
# so one long or wrong message falls back to the template without failing the whole batch.

class ReminderItem(BaseModel):
    key: int
    text: str = Field(min_length=1, max_length=1000)


class RemindersReply(BaseModel):
    messages: list[ReminderItem] = Field(default_factory=list, max_length=20)


# ---- reviewer agent (Phase 12, task "reviewer", optional) --------------------------------------

class ReviewerFlag(BaseModel):
    plan_rank: int = Field(ge=1, le=3)
    issue: str = Field(min_length=1, max_length=300)
    severity: Literal["low", "medium", "high"]


class ReviewerReply(BaseModel):
    flags: list[ReviewerFlag] = Field(default_factory=list, max_length=9)
    send_back: bool = False
    note: str = Field(default="", max_length=500)
