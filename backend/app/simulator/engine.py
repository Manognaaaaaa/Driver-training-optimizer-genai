"""The simulator engine: moves the clock day by day.

Each simulated day, in order:
  1. random disruptions (trainer absent, room closed, session cancelled), applied directly
  2. new driver absences
  3. sessions that ended are completed; each booking becomes attended or no_show
  4. on Saturday: the legacy booking policy fills the next 3 weeks, then on_week_end runs

Every day uses its own seeded random.Random(f"{seed}:{date}:{purpose}"), so advancing 7 days twice
gives exactly the same data as advancing 14 days once (CLAUDE.md rule 11).
"""

from __future__ import annotations

import json
import random
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from functools import lru_cache
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import BACKEND_DIR
from app.models import (
    AuditLog,
    Course,
    Depot,
    DisruptionEvent,
    Driver,
    DriverAbsence,
    Enrollment,
    Reminder,
    Room,
    Trainer,
    TrainingSession,
)
from app.simulator import rules
from app.services.disruption_apply import ApplyEvent, apply_events
from app.simulator.clock import get_sim_state, set_sim_now

GENERATED_DIR = BACKEND_DIR / "data" / "generated"


# ---- small helpers --------------------------------------------------------------------------

def day_rng(seed: int, day: date, purpose: str) -> random.Random:
    return random.Random(f"{seed}:{day.isoformat()}:{purpose}")


def driver_effect(seed: int, driver_id: int) -> float:
    """Per-driver show-up effect, fixed by the seed (not stored)."""
    return random.Random(f"{seed}:driver:{driver_id}").gauss(0.0, rules.DRIVER_EFFECT_SD)


def week_noise(seed: int, day: date) -> float:
    iso_year, iso_week, _ = day.isocalendar()
    return random.Random(f"{seed}:week:{iso_year}-{iso_week}").gauss(0.0, rules.WEEKLY_NOISE_SD)


def shift_on(shift: str, day: date) -> str:
    """The shift a driver works on a given day: rotating is day in even ISO weeks, night in odd."""
    if shift != "rotating":
        return shift
    return "day" if day.isocalendar()[1] % 2 == 0 else "night"


def shift_intervals(shift: str, day: date) -> list[tuple[datetime, datetime]]:
    """On-shift time windows that could touch `day` (night shifts cross midnight)."""
    out = []
    for d in (day - timedelta(days=1), day):
        worked = shift_on(shift, d)
        if worked == "day":
            out.append((datetime.combine(d, rules.DAY_SHIFT[0]), datetime.combine(d, rules.DAY_SHIFT[1])))
        else:
            out.append((datetime.combine(d, rules.NIGHT_SHIFT[0]),
                        datetime.combine(d + timedelta(days=1), rules.NIGHT_SHIFT[1])))
    return out


def clashes_with_shift(shift: str, start: datetime, end: datetime) -> bool:
    return any(s < end and start < e for s, e in shift_intervals(shift, start.date()))


def is_absent(absences: list[tuple[date, date]], day: date) -> bool:
    return any(a <= day <= b for a, b in absences)


def show_up_probability(seed: int, driver_id: int, shift: str, start: datetime, end: datetime, reminder: float = 0.0) -> float:
    p = rules.SHOW_UP_BASE[shift]
    if clashes_with_shift(shift, start, end):
        p -= rules.SHIFT_CLASH_PENALTY
    if shift_on(shift, start.date()) == "night" and start.hour < 12:
        p -= rules.NIGHT_MORNING_PENALTY
    p += driver_effect(seed, driver_id) + week_noise(seed, start.date()) + reminder
    return min(rules.SHOW_UP_MAX, max(rules.SHOW_UP_MIN, p))


def is_eligible(course: rules.CourseDef, depot_name: str, shift: str) -> bool:
    if course.eligible_depots is not None and depot_name not in course.eligible_depots:
        return False
    if course.eligible_shifts is not None and shift not in course.eligible_shifts:
        return False
    return True


@lru_cache
def _load_absence_reasons(path: Path) -> tuple[tuple[str, str], ...]:
    if path.is_file():
        items = json.loads(path.read_text(encoding="utf-8")).get("items", [])
        reasons = tuple((i["text"], i["category"]) for i in items if i.get("text"))
        if reasons:
            return reasons
    return rules.FALLBACK_ABSENCE_REASONS


def absence_reasons() -> tuple[tuple[str, str], ...]:
    return _load_absence_reasons(GENERATED_DIR / "absence_reasons.json")


def audit(db: Session, action: str, sim_time: datetime, entity_type: str | None = None,
          entity_id: int | None = None, **details) -> None:
    db.add(AuditLog(actor="simulator", action=action, entity_type=entity_type, entity_id=entity_id,
                    details=details, sim_time=sim_time))


# ---- phase hooks ----------------------------------------------------------------------------

def reminder_effect(db: Session, enrollment: Enrollment) -> float:
    """Phase 10 hook: rules.REMINDER_EFFECT for a treatment driver whose reminder was sent for this session,
    else 0. Control drivers, failed reminders and unreminded bookings get nothing (a simulation assumption)."""
    sent = db.scalar(select(Reminder.id).where(
        Reminder.driver_id == enrollment.driver_id, Reminder.session_id == enrollment.session_id,
        Reminder.group == "treatment", Reminder.status == "sent").limit(1))
    return rules.REMINDER_EFFECT if sent is not None else 0.0


def on_week_end(db: Session, sim_now: datetime, seed: int | None = None, llm_call=None) -> None:
    """Runs after every simulated Saturday: forecast snapshot per course, then alerts (Phase 4), then the
    reminder trial (Phase 10; llm_call None writes template messages, so no network is needed)."""
    from app.services.alerts import on_week_end as refresh_alerts  # local import: services import the engine
    from app.services.reminders import run_weekly
    refresh_alerts(db, sim_now)
    if seed is not None:
        run_weekly(db, sim_now, seed, llm_call)


# ---- legacy booking policy ------------------------------------------------------------------

def book_upcoming(db: Session, now: datetime, horizon_days: int, rng: random.Random) -> dict[str, int]:
    """Fill free seats in sessions starting in [now, now + horizon) with eligible drivers.

    Simple manual-style rule, no optimisation. It checks capacity, active, not absent, at most one
    session per day, not already booked in the course and not already completed. It ignores the
    shift rules on purpose (see rules.py). Returns bookings made per course code.
    """
    sessions = db.scalars(
        select(TrainingSession)
        .where(TrainingSession.status == "scheduled")
        .where(TrainingSession.start >= now, TrainingSession.start < now + timedelta(days=horizon_days))
        .order_by(TrainingSession.start, TrainingSession.id)
    ).all()
    if not sessions:
        return {}

    courses = {c.id: rules.COURSE_BY_CODE[c.code] for c in db.scalars(select(Course))}
    depot_names = {d.id: d.name for d in db.scalars(select(Depot))}
    drivers = db.scalars(select(Driver).where(Driver.is_active.is_(True)).order_by(Driver.id)).all()
    eligible = {
        cid: [d.id for d in drivers if is_eligible(cdef, depot_names[d.depot_id], d.shift)]
        for cid, cdef in courses.items()
    }

    completed: set[tuple[int, int]] = set()
    booked_course: set[tuple[int, int]] = set()
    busy_days: set[tuple[int, date]] = set()
    seats_taken: dict[int, int] = defaultdict(int)
    rows = db.execute(
        select(Enrollment.driver_id, Enrollment.session_id, Enrollment.status,
               TrainingSession.course_id, TrainingSession.start)
        .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
        .where(Enrollment.status.in_(("booked", "attended")))
    ).all()
    for driver_id, session_id, status, course_id, start in rows:
        if status == "attended":
            completed.add((driver_id, course_id))
        else:
            booked_course.add((driver_id, course_id))
            busy_days.add((driver_id, start.date()))
            seats_taken[session_id] += 1

    absences: dict[int, list[tuple[date, date]]] = defaultdict(list)
    for a in db.scalars(select(DriverAbsence)):
        absences[a.driver_id].append((a.start_date, a.end_date))

    made: dict[str, int] = defaultdict(int)
    for s in sessions:
        free = s.capacity - seats_taken[s.id]
        if free <= 0:
            continue
        day = s.start.date()
        candidates = [
            d for d in eligible[s.course_id]
            if (d, s.course_id) not in completed
            and (d, s.course_id) not in booked_course
            and (d, day) not in busy_days
            and not is_absent(absences[d], day)
        ]
        rng.shuffle(candidates)
        for driver_id in candidates[:free]:
            db.add(Enrollment(driver_id=driver_id, session_id=s.id, status="booked"))
            booked_course.add((driver_id, s.course_id))
            busy_days.add((driver_id, day))
            seats_taken[s.id] += 1
            made[courses[s.course_id].code] += 1
    db.flush()
    return dict(made)


# ---- the daily steps ------------------------------------------------------------------------

@dataclass
class AdvanceResult:
    start: datetime
    end: datetime
    sessions_completed: int = 0
    attended: int = 0
    no_shows: int = 0
    disruptions: int = 0
    absences: int = 0
    bookings: int = 0
    weeks_ended: list[date] = field(default_factory=list)


def _record_disruption(db: Session, now: datetime, event_type: str, payload: dict, sessions: list[TrainingSession],
                       owner: dict | None = None) -> None:
    """Store a simulator disruption and apply it through the same path typed disruptions use."""
    event = DisruptionEvent(source="simulator", event_type=event_type, status="applied",
                            payload={"events": [{"event_type": event_type, **payload}]})
    db.add(event)
    db.flush()
    day = now.date()
    start = date.fromisoformat(payload.get("start_date", day.isoformat()))
    end = date.fromisoformat(payload.get("end_date", start.isoformat()))
    item = ApplyEvent(event_type=event_type, start_date=start, end_date=end,
                      session_ids=[s.id for s in sessions], **(owner or {}))
    result = apply_events(db, event, [item], actor="simulator", recompute=False)
    event.resolution = {"cancelled_sessions": result.cancelled_sessions,
                        "cancelled_bookings": result.cancelled_bookings, "sim_time": now.isoformat(timespec="minutes")}


def _sample_disruptions(db: Session, seed: int, day: date, now: datetime) -> int:
    rng = day_rng(seed, day, "disruptions")
    upcoming = db.scalars(
        select(TrainingSession)
        .where(TrainingSession.status == "scheduled")
        .where(TrainingSession.start > now, TrainingSession.start < now + timedelta(days=rules.DISRUPTION_LOOKAHEAD_DAYS))
        .order_by(TrainingSession.start, TrainingSession.id)
    ).all()
    count = 0

    def in_range(attr: str, value: int, first: date, last: date) -> list[TrainingSession]:
        return [s for s in upcoming if s.status == "scheduled" and getattr(s, attr) == value
                and first <= s.start.date() <= last]

    if upcoming and rng.random() < rules.TRAINER_ABSENT_RATE:
        anchor = rng.choice(upcoming)
        first = anchor.start.date()
        last = first + timedelta(days=rng.randint(*rules.TRAINER_ABSENT_DAYS_RANGE) - 1)
        trainer = db.get(Trainer, anchor.trainer_id)
        hit = in_range("trainer_id", anchor.trainer_id, first, last)
        _record_disruption(db, now, "trainer_absent",
                           {"trainer_name": trainer.name, "start_date": first.isoformat(), "end_date": last.isoformat()}, hit,
                           {"trainer_id": trainer.id})
        count += 1

    if upcoming and rng.random() < rules.ROOM_CLOSED_RATE:
        anchor = rng.choice(upcoming)
        first = anchor.start.date()
        last = first + timedelta(days=rng.randint(*rules.ROOM_CLOSED_DAYS_RANGE) - 1)
        room = db.get(Room, anchor.room_id)
        hit = in_range("room_id", anchor.room_id, first, last)
        _record_disruption(db, now, "room_closed",
                           {"room_name": room.name, "start_date": first.isoformat(), "end_date": last.isoformat()}, hit,
                           {"room_id": room.id})
        count += 1

    remaining = [s for s in upcoming if s.status == "scheduled"]
    if remaining and rng.random() < rules.SESSION_CANCELLED_RATE:
        s = rng.choice(remaining)
        course = db.get(Course, s.course_id)
        _record_disruption(db, now, "session_cancelled",
                           {"course_name": course.name, "start_date": s.start.date().isoformat(),
                            "end_date": s.start.date().isoformat(),
                            "time_of_day": rules.time_of_day(s.start.hour)}, [s])
        count += 1
    return count


def _sample_absences(db: Session, seed: int, day: date, now: datetime) -> int:
    rng = day_rng(seed, day, "absences")
    reasons = absence_reasons()
    current: dict[int, list[tuple[date, date]]] = defaultdict(list)
    for a in db.scalars(select(DriverAbsence).where(DriverAbsence.end_date >= day)):
        current[a.driver_id].append((a.start_date, a.end_date))

    count = 0
    for driver in db.scalars(select(Driver).where(Driver.is_active.is_(True)).order_by(Driver.id)):
        roll = rng.random()
        length = rng.randint(*rules.ABSENCE_DAYS_RANGE)
        reason, category = rng.choice(reasons)
        if roll >= rules.ABSENCE_RATE_PER_DRIVER_DAY or is_absent(current[driver.id], day):
            continue
        absence = DriverAbsence(driver_id=driver.id, start_date=day,
                                end_date=day + timedelta(days=length - 1), reason=reason)
        db.add(absence)
        db.flush()
        audit(db, "driver_absence", now, "driver", driver.id, days=length, category=category)
        count += 1
    return count


def _complete_sessions(db: Session, seed: int, day: date, now: datetime, result: AdvanceResult) -> None:
    rng = day_rng(seed, day, "attendance")
    day_end = datetime.combine(day + timedelta(days=1), time.min)
    sessions = db.scalars(
        select(TrainingSession)
        .where(TrainingSession.status == "scheduled", TrainingSession.end <= day_end)
        .order_by(TrainingSession.start, TrainingSession.id)
    ).all()
    for s in sessions:
        s.status = "completed"
        attended = no_show = absent = 0
        enrollments = db.scalars(
            select(Enrollment).where(Enrollment.session_id == s.id, Enrollment.status == "booked").order_by(Enrollment.id)
        ).all()
        for e in enrollments:
            driver = db.get(Driver, e.driver_id)
            roll = rng.random()
            was_absent = db.scalar(
                select(DriverAbsence.id).where(
                    DriverAbsence.driver_id == driver.id,
                    DriverAbsence.start_date <= s.start.date(),
                    DriverAbsence.end_date >= s.start.date(),
                ).limit(1)
            ) is not None
            if was_absent:
                e.status = "no_show"
                absent += 1
                no_show += 1
                continue
            p = show_up_probability(seed, driver.id, driver.shift, s.start, s.end, reminder_effect(db, e))
            if roll < p:
                e.status = "attended"
                attended += 1
            else:
                e.status = "no_show"
                no_show += 1
        audit(db, "session_completed", now, "session", s.id, booked=len(enrollments),
              attended=attended, no_show=no_show, absent=absent)
        result.sessions_completed += 1
        result.attended += attended
        result.no_shows += no_show


# ---- public ---------------------------------------------------------------------------------

def advance(db: Session, days: int, llm_call=None, reminders: bool = True) -> AdvanceResult:
    """Move the simulated clock forward `days` days, one day at a time, and commit.

    `llm_call` writes the Saturday reminders (Phase 10); None uses templates. With an LLM the advance also
    commits at each Saturday that has reminders (see services/reminders.py). reminders=False skips the trial,
    for evaluation worlds recorded before Phase 10 (scripts/solver_eval.build_world)."""
    if days < 1:
        raise ValueError("days must be at least 1")
    state = get_sim_state(db)
    seed = state.seed
    start = state.now
    result = AdvanceResult(start=start, end=start)

    now = start
    for _ in range(days):
        day = now.date()
        result.disruptions += _sample_disruptions(db, seed, day, now)
        result.absences += _sample_absences(db, seed, day, now)
        _complete_sessions(db, seed, day, now, result)

        next_midnight = datetime.combine(day + timedelta(days=1), time.min)
        if day.weekday() == rules.SATURDAY:
            made = book_upcoming(db, next_midnight, rules.WEEKLY_BOOKING_HORIZON_DAYS, day_rng(seed, day, "booking"))
            booked = sum(made.values())
            result.bookings += booked
            audit(db, "weekly_booking", next_midnight, bookings=booked, by_course=made)
            on_week_end(db, next_midnight, seed if reminders else None, llm_call)
            result.weeks_ended.append(day)

        set_sim_now(db, next_midnight)
        now = next_midnight
        db.flush()

    result.end = now
    audit(db, "advance", now, days=days, start=start.isoformat(), end=now.isoformat(),
          sessions_completed=result.sessions_completed, attended=result.attended, no_shows=result.no_shows,
          disruptions=result.disruptions, absences=result.absences, bookings=result.bookings)
    from app.live.bus import publish_after_commit   # local import, like the other service hooks here
    publish_after_commit(db, "sim_advanced", now=now, days=days, sessions_completed=result.sessions_completed,
                         attended=result.attended, no_shows=result.no_shows)
    db.commit()
    return result
