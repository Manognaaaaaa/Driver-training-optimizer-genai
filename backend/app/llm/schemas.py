"""Pydantic schemas for every LLM reply. Each task validates its JSON against one of these.

Later phases add their schemas here (strategy specs, parsed disruptions, alert text, ...).
"""

from typing import Literal

from pydantic import BaseModel, Field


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
