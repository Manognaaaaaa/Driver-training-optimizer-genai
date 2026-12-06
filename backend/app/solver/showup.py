"""Predicted show-up for one driver in one session: the Phase 4 course rate, adjusted by shift and hour.

The factors come from this year's finished bookings (attended or no-show). Bookings are labelled by
how the session sat against the driver's shift that day:
- fit: no clash with the shift, and not a morning session for a driver working nights
- clash: the session overlaps the shift
- night_morning: the driver works nights and the session starts before 12:00

The legacy booking run made many clash and night_morning bookings on purpose. The checker never allows
those, so the rates for new seats are learned from fit bookings only. A driver's current booking is
priced with the rate for its own label, which is how a move to a fitting slot shows a gain.

Every rate is shrunk toward the fleet rate (rules.SHRINK_PRIOR observations, as in Phase 4). Counts
only: no names, no ids leave this module.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Driver, Enrollment, TrainingSession
from app.services.forecasting import shrink
from app.simulator import rules
from app.simulator.engine import clashes_with_shift, shift_on

P_MIN, P_MAX = 0.02, 0.99


def fit_label(shift: str, start: datetime, end: datetime) -> str:
    if clashes_with_shift(shift, start, end):
        return "clash"
    if shift_on(shift, start.date()) == "night" and start.hour < 12:
        return "night_morning"
    return "fit"


@dataclass
class _Rate:
    attended: Counter = field(default_factory=Counter)
    finished: Counter = field(default_factory=Counter)

    def add(self, key, attended: bool) -> None:
        self.finished[key] += 1
        self.attended[key] += int(attended)

    def rate(self, key, prior_rate: float) -> float:
        n = self.finished[key]
        return shrink(self.attended[key] / n if n else None, n, prior_rate)


@dataclass
class ShowUpModel:
    fleet: float                                 # all finished bookings
    fleet_fit: float                             # fit bookings only
    by_slot: _Rate                               # fit bookings by (shift worked that day, hour)
    by_label: _Rate                              # all bookings by fit label
    by_course: _Rate                             # fit bookings by course id

    def course_ratio(self, course_id: int) -> float:
        return self.by_course.rate(course_id, self.fleet_fit) / self.fleet_fit if self.fleet_fit else 1.0

    def predict(self, course_id: int, shift: str, start: datetime, end: datetime) -> float:
        """Show-up probability for a driver with this shift in a session at this time."""
        label = fit_label(shift, start, end)
        if label == "fit":
            base = self.by_slot.rate((shift_on(shift, start.date()), start.hour), self.fleet_fit)
        else:
            base = self.by_label.rate(label, self.fleet)
        return min(P_MAX, max(P_MIN, base * self.course_ratio(course_id)))


def build_showup(db: Session, now: datetime) -> ShowUpModel:
    """Learn the rates from finished bookings this year, up to now. One query."""
    rows = db.execute(
        select(Enrollment.status, Driver.shift, TrainingSession.course_id, TrainingSession.start, TrainingSession.end)
        .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
        .join(Driver, Driver.id == Enrollment.driver_id)
        .where(TrainingSession.status == "completed", Enrollment.status.in_(("attended", "no_show")),
               TrainingSession.start >= datetime(now.year, 1, 1), TrainingSession.start < now))
    by_slot, by_label, by_course = _Rate(), _Rate(), _Rate()
    total = Counter()
    for status, shift, course_id, start, end in rows:
        came = status == "attended"
        label = fit_label(shift, start, end)
        by_label.add(label, came)
        total["n"] += 1
        total["a"] += came
        if label == "fit":
            by_slot.add((shift_on(shift, start.date()), start.hour), came)
            by_course.add(course_id, came)
            total["fit_n"] += 1
            total["fit_a"] += came
    fleet = total["a"] / total["n"] if total["n"] else rules.DEFAULT_SHOW_UP
    fleet_fit = total["fit_a"] / total["fit_n"] if total["fit_n"] else fleet
    return ShowUpModel(fleet=fleet, fleet_fit=fleet_fit, by_slot=by_slot, by_label=by_label, by_course=by_course)
