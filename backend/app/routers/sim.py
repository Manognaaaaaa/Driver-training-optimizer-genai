"""Simulated clock: state, advance, reset and per-course progress for the Simulation page."""

from __future__ import annotations

from datetime import date, datetime

from collections.abc import Callable

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.live.bus import publish_after_commit
from app.config import get_settings
from app.database import get_db
from app.llm.reminders import LLMCallFn
from app.models import AuditLog, Course, Enrollment, TrainingSession, TrainingTarget
from app.simulator.clock import get_sim_state
from app.simulator.engine import advance
from app.routers.planner import get_llm_call, get_session_factory
from app.services.calendar_sync import sync_in_background
from app.services.planner_runs import ensure_no_active_run
from app.simulator.seed import seed_database

router = APIRouter(prefix="/sim", tags=["simulation"])


class SimStateOut(BaseModel):
    now: datetime
    seed: int
    year: int
    day_of_year: int


class AdvanceIn(BaseModel):
    days: int = Field(ge=1, le=28)


class AdvanceOut(BaseModel):
    state: SimStateOut
    sessions_completed: int
    attended: int
    no_shows: int
    disruptions: int
    absences: int
    bookings: int


class ResetIn(BaseModel):
    seed: int | None = None


class CourseProgress(BaseModel):
    course_code: str
    course_name: str
    target: int
    attended: int
    booked_upcoming: int
    completion: float
    expected: float


def _state(db: Session) -> SimStateOut:
    s = get_sim_state(db)
    return SimStateOut(now=s.now, seed=s.seed, year=s.now.year, day_of_year=s.now.timetuple().tm_yday)


def _year_fraction(now: datetime) -> float:
    start, end = date(now.year, 1, 1), date(now.year + 1, 1, 1)
    return (now.date() - start).days / (end - start).days


@router.get("/state", response_model=SimStateOut)
def sim_state(db: Session = Depends(get_db)) -> SimStateOut:
    return _state(db)


@router.post("/advance", response_model=AdvanceOut)
def sim_advance(body: AdvanceIn, background: BackgroundTasks, db: Session = Depends(get_db),
                call: LLMCallFn = Depends(get_llm_call),
                factory: Callable[[], Session] = Depends(get_session_factory)) -> AdvanceOut:
    ensure_no_active_run(db, "advance the simulation")
    r = advance(db, body.days, llm_call=call)       # the LLM writes the Saturday reminders (Phase 10)
    background.add_task(sync_in_background, factory)  # e.g. disruption cancellations of synced sessions
    return AdvanceOut(state=_state(db), sessions_completed=r.sessions_completed, attended=r.attended,
                      no_shows=r.no_shows, disruptions=r.disruptions, absences=r.absences, bookings=r.bookings)


@router.post("/reset", response_model=SimStateOut)
def sim_reset(body: ResetIn, db: Session = Depends(get_db)) -> SimStateOut:
    ensure_no_active_run(db, "reset the simulation")
    seed = body.seed if body.seed is not None else get_settings().SEED
    seed_database(db, seed, reset=True)
    state = _state(db)
    db.add(AuditLog(actor="simulator", action="reset", details={"seed": seed}, sim_time=state.now))
    publish_after_commit(db, "sim_advanced", now=state.now, days=0, reset=True, seed=seed)
    db.commit()
    return state


@router.get("/progress", response_model=list[CourseProgress])
def sim_progress(db: Session = Depends(get_db)) -> list[CourseProgress]:
    now = get_sim_state(db).now
    year = now.year
    targets = dict(db.execute(select(TrainingTarget.course_id, TrainingTarget.target_completions)
                              .where(TrainingTarget.year == year)).all())
    attended = dict(db.execute(
        select(TrainingSession.course_id, func.count())
        .join(Enrollment, Enrollment.session_id == TrainingSession.id)
        .where(Enrollment.status == "attended",
               TrainingSession.start >= datetime(year, 1, 1), TrainingSession.start < datetime(year + 1, 1, 1))
        .group_by(TrainingSession.course_id)
    ).all())
    booked = dict(db.execute(
        select(TrainingSession.course_id, func.count())
        .join(Enrollment, Enrollment.session_id == TrainingSession.id)
        .where(Enrollment.status == "booked", TrainingSession.status == "scheduled", TrainingSession.start >= now)
        .group_by(TrainingSession.course_id)
    ).all())
    expected = round(_year_fraction(now), 4)
    out = []
    for c in db.scalars(select(Course).order_by(Course.name)):
        target = targets.get(c.id, 0)
        done = attended.get(c.id, 0)
        out.append(CourseProgress(
            course_code=c.code, course_name=c.name, target=target, attended=done,
            booked_upcoming=booked.get(c.id, 0),
            completion=round(done / target, 4) if target else 0.0, expected=expected,
        ))
    return out
