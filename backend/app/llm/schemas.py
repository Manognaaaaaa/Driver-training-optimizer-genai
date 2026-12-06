"""Pydantic schemas for every LLM reply. Each task validates its JSON against one of these.

Later phases add their schemas here (strategy specs, parsed disruptions, alert text, ...).
"""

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
