"""Planning: alerts, forecasts, disruptions, planner runs, strategies, plans,
reminders and the calendar outbox."""

from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models._common import one_of, wall_clock_now

# Phase 4 definitions: achieved, low (p_hit > 0.8), medium, high (p_hit < 0.5), insufficient_data.
RISK_LEVELS = ("achieved", "low", "medium", "high", "insufficient_data")
SHORTFALL_TYPES = ("capacity_gap", "attendance_gap", "pool_gap")
ALERT_STATUSES = (
    "open", "planning", "plans_ready", "approved", "rejected", "resolved", "no_valid_plans",
)
DISRUPTION_SOURCES = ("simulator", "typed")
DISRUPTION_STATUSES = ("parsed", "needs_confirmation", "applied", "rejected", "failed")
PLANNER_RUN_STATUSES = ("queued", "running", "done", "failed")
SPEC_SOURCES = ("llm", "fallback")
SPEC_STATUSES = ("active", "kept", "replaced", "dropped", "invalid", "duplicate")
PLAN_SOURCES = ("solver", "greedy")
PLAN_STATUSES = ("proposed", "approved", "rejected", "superseded")
REMINDER_GROUPS = ("treatment", "control")
REMINDER_STATUSES = ("pending", "sent", "failed", "control")
REMINDER_SOURCES = ("llm", "template")
OUTBOX_ACTIONS = ("create", "update", "delete")
OUTBOX_STATUSES = ("pending", "done", "failed")


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (
        one_of("status", ALERT_STATUSES, "ck_alerts_status"),
        one_of("risk_level", RISK_LEVELS, "ck_alerts_risk_level"),
        one_of("shortfall_type", SHORTFALL_TYPES, "ck_alerts_shortfall_type"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)
    risk_level: Mapped[str] = mapped_column(String(10))
    shortfall_type: Mapped[str] = mapped_column(String(20))
    details: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    opened_at: Mapped[datetime] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, default=None)


class ForecastSnapshot(Base):
    __tablename__ = "forecast_snapshots"
    __table_args__ = (one_of("risk_level", RISK_LEVELS, "ck_forecast_snapshots_risk_level"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id"), index=True)
    sim_date: Mapped[date] = mapped_column(Date)
    attended: Mapped[int] = mapped_column(Integer)
    target: Mapped[int] = mapped_column(Integer)
    projected: Mapped[float] = mapped_column(Float)
    low: Mapped[float] = mapped_column(Float)
    high: Mapped[float] = mapped_column(Float)
    p_hit: Mapped[float] = mapped_column(Float)
    risk_level: Mapped[str] = mapped_column(String(10))
    details: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class DisruptionEvent(Base):
    __tablename__ = "disruption_events"
    __table_args__ = (
        one_of("source", DISRUPTION_SOURCES, "ck_disruption_events_source"),
        one_of("status", DISRUPTION_STATUSES, "ck_disruption_events_status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    source: Mapped[str] = mapped_column(String(20))
    raw_text: Mapped[str | None] = mapped_column(Text, default=None)
    event_type: Mapped[str] = mapped_column(String(50))
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    resolution: Mapped[dict[str, Any] | None] = mapped_column(JSON, default=None)
    status: Mapped[str] = mapped_column(String(20), default="parsed")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)


class PlannerRun(Base):
    __tablename__ = "planner_runs"
    __table_args__ = (one_of("status", PLANNER_RUN_STATUSES, "ck_planner_runs_status"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="queued")
    n_rounds: Mapped[int] = mapped_column(Integer, default=0)
    n_specs: Mapped[int] = mapped_column(Integer, default=0)
    n_plans_valid: Mapped[int] = mapped_column(Integer, default=0)
    total_tokens: Mapped[int] = mapped_column(Integer, default=0)
    duration_ms: Mapped[int | None] = mapped_column(Integer, default=None)
    error: Mapped[str | None] = mapped_column(Text, default=None)
    # Phase 7: trace per round (LLM call, tokens, kept or replaced and why) and live progress.
    details: Mapped[dict[str, Any] | None] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)


class StrategySpec(Base):
    __tablename__ = "strategy_specs"
    __table_args__ = (one_of("source", SPEC_SOURCES, "ck_strategy_specs_source"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("planner_runs.id"), index=True)
    round: Mapped[int] = mapped_column(Integer)
    index: Mapped[int] = mapped_column(Integer)
    spec: Mapped[dict[str, Any]] = mapped_column(JSON)
    is_valid: Mapped[bool] = mapped_column(Boolean, default=False)
    is_duplicate: Mapped[bool] = mapped_column(Boolean, default=False)
    source: Mapped[str] = mapped_column(String(20), default="llm")
    # Phase 7: active | kept | replaced | dropped | invalid | duplicate, and why (validation error or
    # the strategist's reason for a replacement).
    status: Mapped[str | None] = mapped_column(String(20), default="active")
    note: Mapped[str | None] = mapped_column(Text, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)


class Plan(Base):
    __tablename__ = "plans"
    __table_args__ = (
        one_of("source", PLAN_SOURCES, "ck_plans_source"),
        one_of("status", PLAN_STATUSES, "ck_plans_status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("planner_runs.id"), index=True)
    spec_id: Mapped[int | None] = mapped_column(ForeignKey("strategy_specs.id"), index=True, default=None)
    source: Mapped[str] = mapped_column(String(20), default="solver")
    actions: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    plan_hash: Mapped[str] = mapped_column(String(64), index=True)
    is_valid: Mapped[bool] = mapped_column(Boolean, default=False)
    violations: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    scores: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    solver_stats: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    is_pareto: Mapped[bool] = mapped_column(Boolean, default=False)
    rank: Mapped[int | None] = mapped_column(Integer, default=None)
    tag: Mapped[str | None] = mapped_column(String(50), default=None)
    status: Mapped[str] = mapped_column(String(20), default="proposed")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)


class Reminder(Base):
    """One booking picked for the Phase 10 reminder trial. Control rows are stored too, with no text.

    status: pending (treatment, not written yet) | sent | failed | control."""

    __tablename__ = "reminders"
    __table_args__ = (one_of("group", REMINDER_GROUPS, "ck_reminders_group"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    driver_id: Mapped[int] = mapped_column(ForeignKey("drivers.id"), index=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("sessions.id"), index=True)
    text: Mapped[str] = mapped_column(Text)
    group: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)
    # Phase 10 (nullable, so ensure_columns can add them to an older database file)
    enrollment_id: Mapped[int | None] = mapped_column(ForeignKey("enrollments.id"), index=True, default=None)
    predicted_show_up: Mapped[float | None] = mapped_column(Float, default=None)
    source: Mapped[str | None] = mapped_column(String(20), default=None)        # llm | template; None for control
    llm_call_id: Mapped[int | None] = mapped_column(Integer, default=None)
    batch_week: Mapped[date | None] = mapped_column(Date, default=None)          # the Saturday that picked it
    sim_time: Mapped[datetime | None] = mapped_column(DateTime, default=None)


class CalendarOutbox(Base):
    __tablename__ = "calendar_outbox"
    __table_args__ = (
        one_of("action", OUTBOX_ACTIONS, "ck_calendar_outbox_action"),
        one_of("status", OUTBOX_STATUSES, "ck_calendar_outbox_status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[int] = mapped_column(ForeignKey("sessions.id"), index=True)
    action: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="pending")
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=wall_clock_now)
    # Phase 11 (nullable, so ensure_columns can add them to an older database file)
    note: Mapped[str | None] = mapped_column(String(40), default=None)          # e.g. "dry_run"
    payload: Mapped[dict[str, Any] | None] = mapped_column(JSON, default=None)  # what was (or would be) sent
    processed_at: Mapped[datetime | None] = mapped_column(DateTime, default=None)
