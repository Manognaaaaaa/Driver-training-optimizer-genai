"""Import every model so Base.metadata knows all 23 tables."""

from app.models.audit import AuditLog
from app.models.llm import LLMCache, LLMCall
from app.models.master import Course, Depot, Driver, Room, Trainer, TrainerCourse, TrainingTarget
from app.models.planning import (
    Alert,
    CalendarOutbox,
    DisruptionEvent,
    ForecastSnapshot,
    Plan,
    PlannerRun,
    Reminder,
    StrategySpec,
)
from app.models.scheduling import DriverAbsence, Enrollment, ResourceBlock, SimState, TrainingSession

__all__ = [
    "Alert", "AuditLog", "CalendarOutbox", "Course", "Depot", "DisruptionEvent", "Driver",
    "DriverAbsence", "Enrollment", "ForecastSnapshot", "LLMCache", "LLMCall", "Plan",
    "PlannerRun", "Reminder", "ResourceBlock", "Room", "SimState", "StrategySpec", "Trainer", "TrainerCourse",
    "TrainingSession", "TrainingTarget",
]

EXPECTED_TABLE_COUNT = 23
