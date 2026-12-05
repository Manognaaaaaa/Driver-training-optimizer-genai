"""Request and response models for sessions, enrollments and the calendar."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class SessionIn(BaseModel):
    course_id: int
    trainer_id: int
    room_id: int
    start: datetime
    capacity: int | None = Field(None, ge=1, le=100)


class SessionPatch(BaseModel):
    course_id: int | None = None
    trainer_id: int | None = None
    room_id: int | None = None
    start: datetime | None = None
    capacity: int | None = Field(None, ge=1, le=100)


class SessionOut(BaseModel):
    id: int
    course_id: int
    course_name: str
    trainer_id: int
    trainer_name: str
    room_id: int
    room_name: str
    depot_id: int
    depot_name: str
    start: datetime
    end: datetime
    capacity: int
    booked: int
    fill_rate: float
    status: str
    source: str


class RosterRow(BaseModel):
    enrollment_id: int
    driver_id: int
    employee_code: str
    driver_name: str
    shift: str
    status: str


class SessionDetail(SessionOut):
    roster: list[RosterRow]


class EnrollmentIn(BaseModel):
    driver_id: int
    session_id: int


class EnrollmentPatch(BaseModel):
    status: Literal["cancelled"]


class EnrollmentOut(BaseModel):
    id: int
    driver_id: int
    employee_code: str
    driver_name: str
    session_id: int
    course_name: str
    start: datetime
    status: str
