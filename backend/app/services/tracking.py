"""Tracking: target vs actual per course. Facts only, no modelling (that is forecasting.py).

Weeks end on Saturday, the same day the simulator runs its weekly hook. A week counts as
history once its Saturday is before sim now.
"""

from __future__ import annotations

from bisect import bisect_right
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Course, Depot, Driver, Enrollment, TrainingSession, TrainingTarget
from app.simulator import rules
from app.simulator.engine import is_eligible

FINISHED = ("attended", "no_show")


def week_end(d: date) -> date:
    """The Saturday on or after `d`."""
    return d + timedelta(days=(rules.SATURDAY - d.weekday()) % 7)


def year_week_ends(year: int) -> list[date]:
    """Every Saturday of the year, plus 31 Dec when the year does not end on a Saturday."""
    first = week_end(date(year, 1, 1))
    out = [first + timedelta(weeks=i) for i in range(54) if (first + timedelta(weeks=i)).year == year]
    if out[-1] != date(year, 12, 31):
        out.append(date(year, 12, 31))
    return out


@dataclass
class WeekStat:
    week_end: date
    finished: int = 0   # bookings in completed sessions (attended + no_show)
    attended: int = 0
    seats: int = 0      # capacity of sessions held that week
    booked: int = 0     # bookings in those sessions


@dataclass
class CourseFacts:
    course_id: int
    code: str
    name: str
    target: int
    attended: int
    completed_sessions: int
    pace: float
    future_sessions: int
    booked_future: int
    free_future: int
    pool_size: int
    pool_left: int
    history: list[WeekStat] = field(default_factory=list)
    # attended per session date, for the cumulative series
    attended_by_day: dict[date, int] = field(default_factory=dict)

    @property
    def gap(self) -> int:
        return max(self.target - self.attended, 0)

    @property
    def seats_left(self) -> int:
        return self.booked_future + self.free_future


class Pace:
    """Target pace weighted by working days (Sunday to Thursday)."""

    def __init__(self, year: int) -> None:
        self.days = rules.working_days(year)

    def share(self, upto: date) -> float:
        """Share of the year's working days on or before `upto`."""
        return bisect_right(self.days, upto) / len(self.days)


def _targets(db: Session, year: int) -> dict[int, int]:
    return dict(db.execute(select(TrainingTarget.course_id, TrainingTarget.target_completions)
                           .where(TrainingTarget.year == year)).all())


def _pools(db: Session, courses: list[Course], year: int) -> dict[int, tuple[int, int]]:
    """(eligible active drivers, of those not yet completed) per course."""
    depot_names = {d.id: d.name for d in db.scalars(select(Depot))}
    drivers = db.execute(select(Driver.id, Driver.depot_id, Driver.shift).where(Driver.is_active.is_(True))).all()
    done: dict[int, set[int]] = defaultdict(set)
    rows = db.execute(
        select(TrainingSession.course_id, Enrollment.driver_id)
        .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
        .where(Enrollment.status == "attended", TrainingSession.start >= datetime(year, 1, 1),
               TrainingSession.start < datetime(year + 1, 1, 1))
    ).all()
    for course_id, driver_id in rows:
        done[course_id].add(driver_id)
    out = {}
    for c in courses:
        cdef = rules.COURSE_BY_CODE.get(c.code)
        eligible = [d for d, depot, shift in drivers
                    if cdef is None or is_eligible(cdef, depot_names[depot], shift)]
        out[c.id] = (len(eligible), sum(1 for d in eligible if d not in done[c.id]))
    return out


def all_facts(db: Session, now: datetime) -> dict[int, CourseFacts]:
    """Facts for every course at sim time `now`, keyed by course id."""
    year = rules.SIM_YEAR
    courses = db.scalars(select(Course).order_by(Course.name)).all()
    targets = _targets(db, year)
    pools = _pools(db, list(courses), year)
    pace = Pace(year)
    passed = pace.share(now.date() - timedelta(days=1))

    sessions = db.execute(
        select(TrainingSession.id, TrainingSession.course_id, TrainingSession.start,
               TrainingSession.capacity, TrainingSession.status)
        .where(TrainingSession.start >= datetime(year, 1, 1), TrainingSession.start < datetime(year + 1, 1, 1))
    ).all()
    counts: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for sid, status, n in db.execute(
        select(Enrollment.session_id, Enrollment.status, func.count()).group_by(Enrollment.session_id, Enrollment.status)
    ).all():
        counts[sid][status] = n

    facts = {
        c.id: CourseFacts(
            course_id=c.id, code=c.code, name=c.name, target=targets.get(c.id, 0), attended=0,
            completed_sessions=0, pace=targets.get(c.id, 0) * passed, future_sessions=0, booked_future=0,
            free_future=0, pool_size=pools[c.id][0], pool_left=pools[c.id][1],
        )
        for c in courses
    }
    weeks: dict[int, dict[date, WeekStat]] = defaultdict(dict)
    for sid, course_id, start, capacity, status in sessions:
        f = facts[course_id]
        n = counts[sid]
        if status == "completed":
            att, finished = n["attended"], n["attended"] + n["no_show"]
            f.attended += att
            f.completed_sessions += 1
            day = start.date()
            f.attended_by_day[day] = f.attended_by_day.get(day, 0) + att
            we = week_end(day)
            if we < now.date():
                w = weeks[course_id].setdefault(we, WeekStat(we))
                w.finished += finished
                w.attended += att
                w.seats += capacity
                w.booked += finished
        elif status == "scheduled" and start >= now:
            booked = n["booked"]
            f.future_sessions += 1
            f.booked_future += booked
            f.free_future += max(capacity - booked, 0)
    for course_id, by_week in weeks.items():
        facts[course_id].history = [by_week[k] for k in sorted(by_week)]
    return facts


def course_facts(db: Session, course: Course, now: datetime) -> CourseFacts:
    return all_facts(db, now)[course.id]


@dataclass
class SeriesPoint:
    week_end: date
    actual: int | None   # None for weeks that have not happened yet
    pace: float


def weekly_series(target: int, attended_by_day: dict[date, int], now: datetime) -> list[SeriesPoint]:
    """Cumulative attended at each week end (up to now) and the target pace for the whole year."""
    pace = Pace(rules.SIM_YEAR)
    days = sorted(attended_by_day)
    out, total, i = [], 0, 0
    for we in year_week_ends(rules.SIM_YEAR):
        while i < len(days) and days[i] <= we:
            total += attended_by_day[days[i]]
            i += 1
        out.append(SeriesPoint(we, total if we < now.date() else None, round(target * pace.share(we), 1)))
    return out


def fleet_series(facts: dict[int, CourseFacts], now: datetime) -> list[SeriesPoint]:
    merged: dict[date, int] = defaultdict(int)
    for f in facts.values():
        for d, n in f.attended_by_day.items():
            merged[d] += n
    return weekly_series(sum(f.target for f in facts.values()), merged, now)
