"""Everything the solver may choose from for one alert, built once and reused for every spec.

- Horizon: sim now + PLANNER_MIN_LEAD_HOURS up to sim now + PLANNER_HORIZON_DAYS.
- Existing options: scheduled sessions of the course in the horizon, with their free seats.
- New options: grid slots in the horizon x qualified trainer x room that pass trainer_can_run and
  room_can_host. Ranked by how many drivers can attend the slot; the best NEW_DAYTIME are kept from
  the 09:00 and 14:00 slots and the best NEW_EVENING from 18:00, at most 2 per slot.
- Drivers: active drivers who have not completed the course this year, plus drivers booked on a
  future session of the course (they can be moved).
- Pairs: (driver, option) where the checker allows it: driver_can_book for an enroll, move_allowed
  for a move. Nothing here decides a rule on its own.
- Gain per pair is measured against the Phase 4 forecast (see Pair).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Alert, Course, Driver, Enrollment, Room, Trainer, TrainerCourse, TrainingSession
from app.services import constraints as cc
from app.services.forecasting import CourseForecast, forecast_all
from app.solver.showup import ShowUpModel, build_showup
from app.simulator import rules

NEW_DAYTIME = 20
NEW_EVENING = 10
PER_SLOT = 2
EVENING_HOUR = 18


@dataclass
class Option:
    """A session a driver can be put in: existing (ref = session id) or a candidate new one ("cand:N")."""
    ref: int | str
    start: datetime
    end: datetime
    is_new: bool
    trainer_id: int
    room_id: int
    free: int = 0               # existing: seats free before the plan
    booked: int = 0             # existing: drivers booked now
    capacity: int = 0           # existing capacity, or the new session's default capacity
    capacity_large: int = 0     # new: the room's capacity (larger_sessions)

    @property
    def evening(self) -> bool:
        return self.start.hour >= EVENING_HOUR

    @property
    def hours(self) -> float:
        return (self.end - self.start).total_seconds() / 3600


@dataclass
class Pair:
    """One allowed assignment.

    gain is the expected completions added against the Phase 4 forecast:
    - enroll into an existing free seat: p - fill x show (the forecast already counts that seat)
    - enroll into a new session: p
    - move: p(new) - p(current booking)
    """
    driver_id: int
    ref: int | str
    p: float
    gain: float
    kind: str                   # enroll | move
    from_ref: int | None = None


@dataclass
class DriverGroup:
    shift: str
    depot: str
    booked_ref: int | None = None
    p_current: float = 0.0


@dataclass
class Baseline:
    target: int
    attended: int
    projected: float
    sd: float
    p_hit: float
    show: float
    fill: float
    pool_left: int

    @property
    def ceiling(self) -> float:
        return float(self.attended + self.pool_left)

    @property
    def shortfall(self) -> float:
        """Completions a plan can still usefully add: up to the target, and never past the pool."""
        return max(0.0, min(float(self.target), self.ceiling) - self.projected)


@dataclass
class Candidates:
    alert_id: int
    course_id: int
    course_name: str
    duration_hours: int
    now: datetime
    horizon: tuple[datetime, datetime]
    baseline: Baseline
    existing: list[Option]
    new: list[Option]
    pairs: list[Pair]
    drivers: dict[int, DriverGroup]
    trainer_week_left: dict[tuple[int, date], int] = field(default_factory=dict)

    def option(self, ref) -> Option:
        return self._by_ref[ref]

    def __post_init__(self) -> None:
        self._by_ref = {o.ref: o for o in self.existing + self.new}


def baseline_of(fc: CourseForecast) -> Baseline:
    f, p = fc.facts, fc.projection
    return Baseline(target=f.target, attended=f.attended, projected=p.projected, sd=p.sd, p_hit=p.p_hit,
                    show=fc.show_up, fill=fc.fill, pool_left=f.pool_left)


def grid_slots(start: datetime, end: datetime) -> list[datetime]:
    out, d = [], start.date()
    while d <= end.date():
        if d.weekday() in rules.WORK_WEEKDAYS:
            for h in rules.SLOT_HOURS:
                t = datetime(d.year, d.month, d.day, h)
                if start <= t < end:
                    out.append(t)
        d += timedelta(days=1)
    return out


def build_candidates(db: Session, alert: Alert, now: datetime, showup: ShowUpModel | None = None) -> Candidates:
    settings = get_settings()
    course = db.get(Course, alert.course_id)
    h_start = now + timedelta(hours=settings.PLANNER_MIN_LEAD_HOURS)
    h_end = now + timedelta(days=settings.PLANNER_HORIZON_DAYS)
    fc = forecast_all(db, now)[course.id]
    base = baseline_of(fc)
    showup = showup or build_showup(db, now)

    existing_rows = db.scalars(select(TrainingSession).where(
        TrainingSession.course_id == course.id, TrainingSession.status == "scheduled",
        TrainingSession.start >= h_start, TrainingSession.start < h_end).order_by(TrainingSession.start,
                                                                                    TrainingSession.id)).all()
    booked_rows = db.execute(select(Enrollment.driver_id, TrainingSession.id).join(
        TrainingSession, TrainingSession.id == Enrollment.session_id).where(
        TrainingSession.course_id == course.id, TrainingSession.status == "scheduled", TrainingSession.start > now,
        Enrollment.status == "booked")).all()
    current = {d: s for d, s in booked_rows}
    done = set(db.scalars(select(Enrollment.driver_id).join(
        TrainingSession, TrainingSession.id == Enrollment.session_id).where(
        TrainingSession.course_id == course.id, Enrollment.status == "attended",
        TrainingSession.start >= datetime(now.year, 1, 1))))
    driver_ids = [d for d in db.scalars(select(Driver.id).where(Driver.is_active).order_by(Driver.id))
                  if d not in done]
    trainer_ids = list(db.scalars(select(Trainer.id).join(TrainerCourse, TrainerCourse.trainer_id == Trainer.id)
                                  .where(TrainerCourse.course_id == course.id, Trainer.is_active)
                                  .order_by(Trainer.id)))
    room_ids = list(db.scalars(select(Room.id).order_by(Room.id)))
    weeks = {cc.week_start(h_start.date() + timedelta(days=i)) for i in range((h_end - h_start).days + 1)}
    snap = cc.load_context(db, now, driver_ids=driver_ids, session_ids={s.id for s in existing_rows} | set(current.values()),
                           trainer_ids=trainer_ids, room_ids=room_ids, weeks=weeks)

    drivers: dict[int, DriverGroup] = {}
    for d in driver_ids:
        info = snap.drivers[d]
        g = DriverGroup(info.shift, info.depot)
        if d in current:
            s = snap.sessions[current[d]]
            g.booked_ref = s.ref
            g.p_current = showup.predict(course.id, info.shift, s.start, s.end)
        drivers[d] = g

    def price(d: int, start: datetime, end: datetime) -> float:
        return showup.predict(course.id, drivers[d].shift, start, end)

    def allowed(d: int, ref) -> tuple[str, int | None] | None:
        g = drivers[d]
        if g.booked_ref is not None:
            if g.booked_ref == ref:
                return None
            return ("move", g.booked_ref) if not cc.move_allowed(snap, d, g.booked_ref, ref, course.id) else None
        return ("enroll", None) if not cc.driver_can_book(snap, d, ref, course.id) else None

    q = base.fill * base.show
    pairs: list[Pair] = []

    def add_pairs(opt: Option, ok_drivers: list[tuple[int, str, int | None]]) -> None:
        for d, kind, src in ok_drivers:
            p = price(d, opt.start, opt.end)
            if kind == "move":
                gain = p - drivers[d].p_current
            else:
                gain = p if opt.is_new else p - q
            pairs.append(Pair(d, opt.ref, round(p, 4), round(gain, 4), kind, src))

    existing: list[Option] = []
    for s in existing_rows:
        info = snap.sessions[s.id]
        booked = len(snap.seats.get(s.id, ()))
        opt = Option(s.id, s.start, s.end, False, s.trainer_id, s.room_id, free=max(info.capacity - booked, 0),
                     booked=booked, capacity=info.capacity)
        existing.append(opt)
        add_pairs(opt, [(d, *r) for d in driver_ids if (r := allowed(d, s.id))])

    # new sessions: score each grid slot once with a probe session, then pick trainer and room combos
    ranked: list[tuple[int, datetime, list]] = []
    duration = timedelta(hours=course.duration_hours)
    for t in grid_slots(h_start, h_end):
        slot = cc.Slot(course.id, t, t + duration)
        combos = []
        for tr in trainer_ids:
            if cc.trainer_can_run(snap, tr, slot):
                continue
            for rm in room_ids:
                cap = min(course.default_capacity, snap.rooms[rm].capacity)
                if not cc.room_can_host(snap, rm, slot, cap):
                    combos.append((tr, rm, cap, snap.rooms[rm].capacity))
        if not combos:
            continue
        probe = cc.SessionInfo("probe", course.id, combos[0][0], combos[0][1], t, t + duration, 1, "scheduled",
                               is_new=True)
        snap.add_session(probe)
        ok = [(d, *r) for d in driver_ids if (r := allowed(d, "probe"))]
        del snap.sessions["probe"]
        snap.seats.pop("probe", None)
        ranked.append((len(ok), t, combos, ok))

    new: list[Option] = []
    for evening, keep in ((False, NEW_DAYTIME), (True, NEW_EVENING)):
        chosen = sorted((r for r in ranked if (r[1].hour >= EVENING_HOUR) == evening), key=lambda r: (-r[0], r[1]))
        n = 0
        for count, t, combos, ok in chosen:
            if count < rules.NEW_SESSION_MIN_DRIVERS:
                continue
            used_t, used_r = set(), set()
            per_slot = 0
            for tr, rm, cap, cap_large in combos:
                if n >= keep or per_slot >= PER_SLOT:
                    break
                if tr in used_t or rm in used_r:
                    continue
                opt = Option(f"cand:{len(new) + 1}", t, t + duration, True, tr, rm, capacity=cap,
                             capacity_large=cap_large)
                new.append(opt)
                add_pairs(opt, ok)
                used_t.add(tr)
                used_r.add(rm)
                per_slot += 1
                n += 1

    week_left: dict[tuple[int, date], int] = {}
    for tr in trainer_ids:
        info = snap.trainers[tr]
        for w in weeks:
            used = sum(1 for s in snap.sessions.values() if s.trainer_id == tr and s.status != "cancelled"
                       and not s.is_new and cc.week_start(s.start.date()) == w)
            week_left[(tr, w)] = max(info.max_per_week - used, 0)

    return Candidates(alert_id=alert.id, course_id=course.id, course_name=course.name,
                      duration_hours=course.duration_hours, now=now, horizon=(h_start, h_end), baseline=base,
                      existing=existing, new=new, pairs=pairs, drivers=drivers, trainer_week_left=week_left)
