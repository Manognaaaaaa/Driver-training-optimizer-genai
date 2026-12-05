"""Request and response models for master data: depots, drivers, trainers, rooms, courses."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

Shift = Literal["day", "night", "rotating"]


class DepotOut(BaseModel):
    id: int
    name: str


# ---- drivers ----------------------------------------------------------------------------------

class DriverIn(BaseModel):
    employee_code: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=120)
    nationality: str = Field(min_length=1, max_length=60)
    shift: Shift
    depot_id: int
    hire_date: date
    is_active: bool = True


class DriverPatch(BaseModel):
    employee_code: str | None = Field(None, min_length=1, max_length=20)
    name: str | None = Field(None, min_length=1, max_length=120)
    nationality: str | None = Field(None, min_length=1, max_length=60)
    shift: Shift | None = None
    depot_id: int | None = None
    hire_date: date | None = None
    is_active: bool | None = None


class DriverOut(BaseModel):
    id: int
    employee_code: str
    name: str
    nationality: str
    shift: Shift
    depot_id: int
    depot_name: str
    hire_date: date
    is_active: bool


class BookingOut(BaseModel):
    enrollment_id: int
    session_id: int
    course_name: str
    start: datetime
    status: str


class AbsenceIn(BaseModel):
    start_date: date
    end_date: date
    reason: str = Field(min_length=1, max_length=255)


class AbsenceOut(BaseModel):
    id: int
    start_date: date
    end_date: date
    reason: str


class DriverDetail(DriverOut):
    note: str | None
    upcoming: list[BookingOut]
    completed: list[BookingOut]
    absences: list[AbsenceOut]


# ---- trainers ---------------------------------------------------------------------------------

class TrainerIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    max_sessions_per_week: int = Field(5, ge=1, le=15)
    is_active: bool = True
    course_ids: list[int] = Field(default_factory=list)


class TrainerPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    max_sessions_per_week: int | None = Field(None, ge=1, le=15)
    is_active: bool | None = None
    course_ids: list[int] | None = None


class TrainerOut(BaseModel):
    id: int
    name: str
    max_sessions_per_week: int
    is_active: bool
    course_ids: list[int]


class SessionBrief(BaseModel):
    id: int
    course_name: str
    room_name: str
    start: datetime
    status: str


class TrainerDetail(TrainerOut):
    upcoming: list[SessionBrief]


# ---- rooms ------------------------------------------------------------------------------------

class RoomIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    depot_id: int
    capacity: int = Field(ge=1, le=100)


class RoomPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=100)
    depot_id: int | None = None
    capacity: int | None = Field(None, ge=1, le=100)


class RoomOut(BaseModel):
    id: int
    name: str
    depot_id: int
    depot_name: str
    capacity: int


# ---- courses ----------------------------------------------------------------------------------

class CourseIn(BaseModel):
    code: str = Field(min_length=1, max_length=20)
    name: str = Field(min_length=1, max_length=120)
    duration_hours: int = Field(ge=1, le=8)
    default_capacity: int = Field(ge=1, le=100)
    is_mandatory: bool = False
    target: int = Field(0, ge=0)


class CoursePatch(BaseModel):
    code: str | None = Field(None, min_length=1, max_length=20)
    name: str | None = Field(None, min_length=1, max_length=120)
    duration_hours: int | None = Field(None, ge=1, le=8)
    default_capacity: int | None = Field(None, ge=1, le=100)
    is_mandatory: bool | None = None
    target: int | None = Field(None, ge=0)


class CourseOut(BaseModel):
    id: int
    code: str
    name: str
    duration_hours: int
    default_capacity: int
    is_mandatory: bool
    target: int
