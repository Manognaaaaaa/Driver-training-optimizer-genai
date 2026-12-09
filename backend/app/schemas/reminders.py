"""Reminder trial API shapes (Phase 10). No driver or session ids: names and employee codes only."""

from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel


class GroupStats(BaseModel):
    count: int
    attended: int
    no_show: int
    upcoming: int
    cancelled: int
    finished: int
    show_up_rate: float | None


class Difference(BaseModel):
    difference: float
    low: float
    high: float
    se: float


class WeekBatch(BaseModel):
    week: date | None
    candidates: int
    treatment: int
    control: int
    llm: int
    template: int
    llm_calls: int
    failed_calls: int = 0
    tokens: int
    tokens_per_batch: list[int]


class ReminderSummary(BaseModel):
    groups: dict[str, GroupStats]
    difference: Difference | None
    configured_effect: float
    threshold: float
    messages: dict[str, int]
    weeks: list[WeekBatch]


class ReminderDriver(BaseModel):
    name: str
    employee_code: str
    shift: str


class ReminderOut(BaseModel):
    id: int
    group: str
    status: str
    source: str | None
    text: str | None
    predicted_show_up: float | None
    week: date | None
    sim_time: datetime | None
    driver: ReminderDriver
    course: str
    session_start: datetime
    outcome: str


class ReminderPage(BaseModel):
    items: list[ReminderOut]
    total: int
    limit: int
    offset: int
