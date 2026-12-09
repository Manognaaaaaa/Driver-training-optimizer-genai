"""The constraint checker: the final judge of every plan (CLAUDE.md rule 4). Read-only.

How a check runs:
1. Parse the plan (schema violations come back as violations, not exceptions).
2. load_snapshot: one batch read of every driver, session, trainer, room, booking and absence the plan
   touches. After this nothing queries the database.
3. Apply the actions in order on the snapshot. Each action is checked against the state just before
   it, so a seat freed by an earlier move is free for a later enroll, and a temp ref exists only after
   its add_session. An action with a hallucination or BAD_TEMP_REF violation is not applied (there is
   nothing real to apply). Any other violation is reported and the action is still applied, so later
   capacity and clash counts reflect the plan as written.
4. Plan-level rules (empty plan, too many new sessions, new sessions with too few drivers).

The rule functions are small and pure: (snapshot, context) -> list[Violation]. The solver uses the
same lists through driver_can_book, trainer_can_run and room_can_host, so it can never offer
something the checker refuses. docs/constraint_rules.md lists every code.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.models import (Course, Depot, Driver, DriverAbsence, Enrollment, ResourceBlock, Room, Trainer,
                        TrainerCourse, TrainingSession)
from app.schemas.plan import (AddSession, CheckResult, EnrollDriver, MoveDriver, Plan, Violation, parse_plan,
                              violation)
from app.simulator import rules
from app.simulator.engine import clashes_with_shift, is_absent, is_eligible, shift_on

SessionRef = int | str
TEMP_REF = re.compile(rf"^new:[1-{rules.MAX_NEW_SESSIONS}]$")
STOP = frozenset({"hallucination"})   # categories that stop an action from being applied


def when(dt: datetime) -> str:
    """UI time format, e.g. 'Sun 11 Jan, 09:00'."""
    return f"{dt:%a} {dt.day} {dt:%b}, {dt:%H:%M}"


def week_start(d: date) -> date:
    """Monday of the ISO week, the week the trainer load counts in (same as sessions.validate_session)."""
    return d - timedelta(days=d.weekday())


# ---- snapshot -------------------------------------------------------------------------------

@dataclass
class CourseInfo:
    id: int
    code: str
    name: str
    duration_hours: int


@dataclass
class SessionInfo:
    ref: SessionRef
    course_id: int
    trainer_id: int
    room_id: int
    start: datetime
    end: datetime
    capacity: int
    status: str
    is_new: bool = False


@dataclass
class DriverInfo:
    id: int
    employee_code: str
    name: str
    shift: str
    depot: str
    is_active: bool
    absences: list[tuple[date, date]] = field(default_factory=list)
    bookings: dict[SessionRef, str] = field(default_factory=dict)   # this year, not cancelled

    @property
    def label(self) -> str:
        return f"{self.name} ({self.employee_code})"


@dataclass
class Block:
    """A trainer away or a room closed (Phase 8). time_of_day None means the whole day."""
    start_date: date
    end_date: date
    time_of_day: str | None
    reason: str = ""

    def covers(self, start: datetime) -> bool:
        return (self.start_date <= start.date() <= self.end_date
                and (self.time_of_day is None or self.time_of_day == rules.time_of_day(start.hour)))


def blocked(blocks: Iterable[Block], start: datetime) -> Block | None:
    return next((b for b in blocks if b.covers(start)), None)


def _span(b: Block) -> str:
    first, last = f"{b.start_date:%a} {b.start_date.day} {b.start_date:%b}", f"{b.end_date:%a} {b.end_date.day} {b.end_date:%b}"
    days = first if b.start_date == b.end_date else f"{first} to {last}"
    return f"{days} ({b.time_of_day})" if b.time_of_day else days


@dataclass
class TrainerInfo:
    id: int
    name: str
    is_active: bool
    course_ids: set[int]
    max_per_week: int
    blocks: list[Block] = field(default_factory=list)


@dataclass
class RoomInfo:
    id: int
    name: str
    capacity: int
    blocks: list[Block] = field(default_factory=list)


@dataclass
class Snapshot:
    now: datetime
    courses: dict[int, CourseInfo]
    sessions: dict[SessionRef, SessionInfo]
    drivers: dict[int, DriverInfo]
    trainers: dict[int, TrainerInfo]
    rooms: dict[int, RoomInfo]
    seats: dict[SessionRef, set[int]]   # drivers booked per session

    def session_label(self, s: SessionInfo) -> str:
        course = self.courses.get(s.course_id)
        name = course.name if course else "Session"
        return f"new session {s.ref} ({name}, {when(s.start)})" if s.is_new else f"{name} on {when(s.start)}"

    def booked_sessions(self, driver: DriverInfo) -> list[SessionInfo]:
        return [self.sessions[r] for r, st in driver.bookings.items()
                if st == "booked" and r in self.sessions and self.sessions[r].status == "scheduled"]

    def book(self, driver_id: int, ref: SessionRef) -> None:
        self.drivers[driver_id].bookings[ref] = "booked"
        self.seats.setdefault(ref, set()).add(driver_id)

    def free(self, driver_id: int, ref: SessionRef) -> None:
        self.drivers[driver_id].bookings.pop(ref, None)
        self.seats.get(ref, set()).discard(driver_id)

    def add_session(self, s: SessionInfo) -> None:
        self.sessions[s.ref] = s
        self.seats.setdefault(s.ref, set())


def _session_info(s: TrainingSession) -> SessionInfo:
    return SessionInfo(ref=s.id, course_id=s.course_id, trainer_id=s.trainer_id, room_id=s.room_id, start=s.start,
                       end=s.end, capacity=s.capacity, status=s.status)


def load_context(db: Session, now: datetime, driver_ids: Iterable[int] = (), session_ids: Iterable[int] = (),
                 trainer_ids: Iterable[int] = (), room_ids: Iterable[int] = (),
                 weeks: Iterable[date] = ()) -> Snapshot:
    """One batch read of everything a check needs. `weeks` are ISO-week Mondays whose sessions for the
    given trainers and rooms are loaded (for double booking and weekly load). Phase 6 uses this too."""
    driver_ids, session_ids = set(driver_ids), set(session_ids)
    trainer_ids, room_ids, weeks = set(trainer_ids), set(room_ids), set(weeks)
    year_start, year_end = datetime(now.year, 1, 1), datetime(now.year + 1, 1, 1)

    courses = {c.id: CourseInfo(c.id, c.code, c.name, c.duration_hours) for c in db.scalars(select(Course))}
    sessions: dict[SessionRef, SessionInfo] = {}
    drivers: dict[int, DriverInfo] = {}

    if driver_ids:
        for d, depot in db.execute(select(Driver, Depot.name).join(Depot, Depot.id == Driver.depot_id)
                                   .where(Driver.id.in_(driver_ids))):
            drivers[d.id] = DriverInfo(d.id, d.employee_code, d.name, d.shift, depot, d.is_active)
        for a in db.scalars(select(DriverAbsence).where(DriverAbsence.driver_id.in_(drivers))):
            drivers[a.driver_id].absences.append((a.start_date, a.end_date))
        rows = db.execute(select(Enrollment.driver_id, Enrollment.status, TrainingSession)
                          .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
                          .where(Enrollment.driver_id.in_(drivers), Enrollment.status != "cancelled",
                                 TrainingSession.start >= year_start, TrainingSession.start < year_end))
        for driver_id, status, s in rows:
            drivers[driver_id].bookings[s.id] = status
            sessions[s.id] = _session_info(s)

    if session_ids:
        for s in db.scalars(select(TrainingSession).where(TrainingSession.id.in_(session_ids))):
            sessions[s.id] = _session_info(s)

    if weeks and (trainer_ids or room_ids):
        windows = [and_(TrainingSession.start >= datetime.combine(w, datetime.min.time()),
                        TrainingSession.start < datetime.combine(w + timedelta(days=7), datetime.min.time()))
                   for w in weeks]
        owners = []
        if trainer_ids:
            owners.append(TrainingSession.trainer_id.in_(trainer_ids))
        if room_ids:
            owners.append(TrainingSession.room_id.in_(room_ids))
        for s in db.scalars(select(TrainingSession).where(or_(*owners), or_(*windows),
                                                          TrainingSession.status != "cancelled")):
            sessions[s.id] = _session_info(s)

    seats: dict[SessionRef, set[int]] = defaultdict(set)
    real_ids = [r for r in sessions if isinstance(r, int)]
    if real_ids:
        for driver_id, session_id in db.execute(select(Enrollment.driver_id, Enrollment.session_id).where(
                Enrollment.session_id.in_(real_ids), Enrollment.status == "booked")):
            seats[session_id].add(driver_id)
    for r in real_ids:
        seats.setdefault(r, set())

    trainers: dict[int, TrainerInfo] = {}
    if trainer_ids:
        for t in db.scalars(select(Trainer).where(Trainer.id.in_(trainer_ids))):
            trainers[t.id] = TrainerInfo(t.id, t.name, t.is_active, set(), t.max_sessions_per_week)
        for tc in db.scalars(select(TrainerCourse).where(TrainerCourse.trainer_id.in_(trainers))):
            trainers[tc.trainer_id].course_ids.add(tc.course_id)
    rooms = ({r.id: RoomInfo(r.id, r.name, r.capacity) for r in db.scalars(select(Room).where(Room.id.in_(room_ids)))}
             if room_ids else {})
    if trainers or rooms:
        for b in db.scalars(select(ResourceBlock).where(or_(ResourceBlock.trainer_id.in_(trainers),
                                                            ResourceBlock.room_id.in_(rooms)))):
            info = Block(b.start_date, b.end_date, b.time_of_day, b.reason)
            if b.kind == "trainer" and b.trainer_id in trainers:
                trainers[b.trainer_id].blocks.append(info)
            elif b.kind == "room" and b.room_id in rooms:
                rooms[b.room_id].blocks.append(info)
    return Snapshot(now=now, courses=courses, sessions=sessions, drivers=drivers, trainers=trainers, rooms=rooms,
                    seats=dict(seats))


def load_snapshot(db: Session, plan: Plan, now: datetime) -> Snapshot:
    """Everything this plan touches, in one batch read."""
    driver_ids, session_ids, trainer_ids, room_ids, weeks = set(), set(), set(), set(), set()
    for a in plan.actions:
        if isinstance(a, EnrollDriver):
            driver_ids.add(a.driver_id)
            if isinstance(a.session_ref, int):
                session_ids.add(a.session_ref)
        elif isinstance(a, MoveDriver):
            driver_ids.add(a.driver_id)
            session_ids.add(a.from_session_id)
            if isinstance(a.to_session_ref, int):
                session_ids.add(a.to_session_ref)
        else:
            trainer_ids.add(a.trainer_id)
            room_ids.add(a.room_id)
            weeks.add(week_start(a.start.date()))
    return load_context(db, now, driver_ids, session_ids, trainer_ids, room_ids, weeks)


# ---- booking rules --------------------------------------------------------------------------

@dataclass
class BookCtx:
    driver: DriverInfo
    session: SessionInfo
    plan_course_id: int | None = None
    index: int | None = None


Rule = Callable[[Snapshot, Any], list[Violation]]


def _dv(code: str, msg: str, c: BookCtx) -> list[Violation]:
    return [violation(code, msg, c.index, "driver", c.driver.id)]


def _sv(code: str, msg: str, c: BookCtx) -> list[Violation]:
    return [violation(code, msg, c.index, "session", c.session.ref)]


def _timing(code_ctx: tuple[SessionInfo, int | None], snap: Snapshot, label: str) -> list[Violation]:
    """SESSION_IN_PAST or LEAD_TIME for one session."""
    s, index = code_ctx
    if s.start <= snap.now:
        return [violation("SESSION_IN_PAST", f"{label} has already started or finished.", index, "session", s.ref)]
    if s.start < snap.now + timedelta(hours=rules.LEAD_TIME_HOURS):
        return [violation("LEAD_TIME", f"{label} starts less than {rules.LEAD_TIME_HOURS} hours from now "
                                       f"({when(snap.now)}).", index, "session", s.ref)]
    return []


def rule_inactive_driver(snap: Snapshot, c: BookCtx) -> list[Violation]:
    return [] if c.driver.is_active else _dv("INACTIVE_DRIVER", f"{c.driver.label} is not active.", c)


def rule_not_eligible(snap: Snapshot, c: BookCtx) -> list[Violation]:
    course = snap.courses.get(c.session.course_id)
    cdef = rules.COURSE_BY_CODE.get(course.code) if course else None
    if cdef is None or is_eligible(cdef, c.driver.depot, c.driver.shift):
        return []
    return _dv("DRIVER_NOT_ELIGIBLE", f"{c.driver.label} works the {c.driver.shift} shift at {c.driver.depot}, "
                                      f"so cannot take {course.name}.", c)


def rule_absent(snap: Snapshot, c: BookCtx) -> list[Violation]:
    day = c.session.start.date()
    if not is_absent(c.driver.absences, day):
        return []
    return _dv("DRIVER_ABSENT", f"{c.driver.label} is absent on {day:%a} {day.day} {day:%b}.", c)


def rule_not_scheduled(snap: Snapshot, c: BookCtx) -> list[Violation]:
    if c.session.status == "scheduled":
        return []
    return _sv("SESSION_NOT_SCHEDULED", f"{snap.session_label(c.session)} is {c.session.status}.", c)


def rule_timing(snap: Snapshot, c: BookCtx) -> list[Violation]:
    return _timing((c.session, c.index), snap, snap.session_label(c.session))


def rule_wrong_course(snap: Snapshot, c: BookCtx) -> list[Violation]:
    if c.plan_course_id is None or c.session.course_id == c.plan_course_id:
        return []
    want = snap.courses.get(c.plan_course_id)
    return _sv("WRONG_COURSE", f"{snap.session_label(c.session)} is not a {want.name if want else 'plan'} "
                               f"session.", c)


def rule_already_completed(snap: Snapshot, c: BookCtx) -> list[Violation]:
    for ref, status in c.driver.bookings.items():
        s = snap.sessions.get(ref)
        if status == "attended" and s and s.course_id == c.session.course_id:
            course = snap.courses[s.course_id].name
            return _dv("ALREADY_COMPLETED", f"{c.driver.label} already completed {course} this year.", c)
    return []


def rule_already_booked_course(snap: Snapshot, c: BookCtx) -> list[Violation]:
    for s in snap.booked_sessions(c.driver):
        if s.course_id == c.session.course_id:
            where = "this session" if s.ref == c.session.ref else snap.session_label(s)
            return _dv("ALREADY_BOOKED_COURSE", f"{c.driver.label} is already booked on {where}.", c)
    return []


def rule_over_capacity(snap: Snapshot, c: BookCtx) -> list[Violation]:
    taken = snap.seats.get(c.session.ref, set())
    if c.driver.id in taken or len(taken) < c.session.capacity:
        return []
    return _sv("OVER_CAPACITY", f"{snap.session_label(c.session)} is full ({c.session.capacity} seats).", c)


def rule_on_shift(snap: Snapshot, c: BookCtx) -> list[Violation]:
    s = c.session
    if not clashes_with_shift(c.driver.shift, s.start, s.end):
        return []
    worked = shift_on(c.driver.shift, s.start.date())
    return _dv("DRIVER_ON_SHIFT", f"{c.driver.label} is on the {worked} shift during {snap.session_label(s)}.", c)


def rule_night_morning(snap: Snapshot, c: BookCtx) -> list[Violation]:
    s = c.session
    if shift_on(c.driver.shift, s.start.date()) != "night" or s.start.hour >= 12:
        return []
    return _dv("NIGHT_SHIFT_MORNING", f"{c.driver.label} works nights that week and {snap.session_label(s)} "
                                      f"starts before 12:00.", c)


def rule_driver_clashes(snap: Snapshot, c: BookCtx) -> list[Violation]:
    """Overlap, same day, or too little rest. Each pair of sessions is reported under one code only."""
    s, out = c.session, []
    others = [o for o in snap.booked_sessions(c.driver) if o.ref != s.ref]
    overlap = [o for o in others if o.start < s.end and s.start < o.end]
    if overlap:
        out += _dv("DRIVER_DOUBLE_BOOKED", f"{c.driver.label} is already booked on {snap.session_label(overlap[0])} "
                                           f"at the same time.", c)
    same_day = [o for o in others if o not in overlap and o.start.date() == s.start.date()]
    if len(same_day) >= rules.MAX_SESSIONS_PER_DAY:
        out += _dv("MAX_SESSIONS_PER_DAY", f"{c.driver.label} already has {snap.session_label(same_day[0])} "
                                           f"that day.", c)
    rest = timedelta(hours=rules.MIN_REST_HOURS)
    for o in others:
        if o in overlap or o.start.date() == s.start.date():
            continue
        gap = s.start - o.end if o.end <= s.start else o.start - s.end
        if gap < rest:
            out += _dv("MIN_REST_GAP", f"{c.driver.label} would have only {gap.total_seconds() / 3600:.0f} hours "
                                       f"between {snap.session_label(o)} and this session "
                                       f"(at least {rules.MIN_REST_HOURS} needed).", c)
            break
    return out


BOOKING_RULES: tuple[Rule, ...] = (
    rule_inactive_driver, rule_not_eligible, rule_absent, rule_not_scheduled, rule_timing, rule_wrong_course,
    rule_already_completed, rule_already_booked_course, rule_over_capacity, rule_on_shift, rule_night_morning,
    rule_driver_clashes,
)


# ---- new sessions: slot, trainer and room rules ----------------------------------------------

@dataclass
class Slot:
    course_id: int
    start: datetime
    end: datetime
    ref: SessionRef | None = None   # the session being created, excluded from its own clash checks
    index: int | None = None


@dataclass
class TrainerCtx:
    trainer: TrainerInfo
    slot: Slot


@dataclass
class RoomCtx:
    room: RoomInfo
    slot: Slot
    capacity: int


def _slot_label(snap: Snapshot, slot: Slot) -> str:
    course = snap.courses.get(slot.course_id)
    return f"{course.name if course else 'Session'} on {when(slot.start)}"


def rule_off_grid(snap: Snapshot, c: TrainerCtx) -> list[Violation]:
    st = c.slot.start
    if (st.weekday() in rules.WORK_WEEKDAYS and st.hour in rules.SLOT_HOURS
            and not (st.minute or st.second or st.microsecond)):
        return []
    times = ", ".join(f"{h:02d}:00" for h in rules.SLOT_HOURS)
    return [violation("OFF_GRID_SLOT", f"Sessions run Sunday to Thursday at {times}. {when(st)} is not one of "
                                       f"those slots.", c.slot.index, "session", c.slot.ref)]


def rule_duration(snap: Snapshot, c: TrainerCtx) -> list[Violation]:
    course = snap.courses.get(c.slot.course_id)
    if course is None or c.slot.end - c.slot.start == timedelta(hours=course.duration_hours):
        return []
    return [violation("BAD_DURATION", f"{course.name} lasts {course.duration_hours} hours, but this session runs "
                                      f"{when(c.slot.start)} to {c.slot.end:%H:%M}.", c.slot.index, "session",
                      c.slot.ref)]


def rule_slot_timing(snap: Snapshot, c: TrainerCtx) -> list[Violation]:
    probe = SessionInfo(c.slot.ref or "slot", c.slot.course_id, 0, 0, c.slot.start, c.slot.end, 0, "scheduled")
    return _timing((probe, c.slot.index), snap, f"The new session ({when(c.slot.start)})")


def _tv(code: str, msg: str, c: TrainerCtx) -> list[Violation]:
    return [violation(code, msg, c.slot.index, "trainer", c.trainer.id)]


def rule_trainer_inactive(snap: Snapshot, c: TrainerCtx) -> list[Violation]:
    return [] if c.trainer.is_active else _tv("TRAINER_INACTIVE", f"{c.trainer.name} is not active.", c)


def rule_trainer_qualified(snap: Snapshot, c: TrainerCtx) -> list[Violation]:
    if c.slot.course_id in c.trainer.course_ids:
        return []
    course = snap.courses.get(c.slot.course_id)
    return _tv("TRAINER_NOT_QUALIFIED", f"{c.trainer.name} is not qualified to teach "
                                        f"{course.name if course else 'this course'}.", c)


def rule_trainer_unavailable(snap: Snapshot, c: TrainerCtx) -> list[Violation]:
    b = blocked(c.trainer.blocks, c.slot.start)
    if b is None:
        return []
    return _tv("TRAINER_UNAVAILABLE", f"{c.trainer.name} is away {_span(b)}.", c)


def _owned(snap: Snapshot, attr: str, owner_id: int, exclude: SessionRef | None) -> list[SessionInfo]:
    return [s for s in snap.sessions.values()
            if getattr(s, attr) == owner_id and s.status != "cancelled" and s.ref != exclude]


def rule_trainer_double_booked(snap: Snapshot, c: TrainerCtx) -> list[Violation]:
    for s in _owned(snap, "trainer_id", c.trainer.id, c.slot.ref):
        if s.status == "scheduled" and s.start < c.slot.end and c.slot.start < s.end:
            return _tv("TRAINER_DOUBLE_BOOKED", f"{c.trainer.name} already teaches {snap.session_label(s)}.", c)
    return []


def rule_trainer_weekly_load(snap: Snapshot, c: TrainerCtx) -> list[Violation]:
    week = week_start(c.slot.start.date())
    n = sum(1 for s in _owned(snap, "trainer_id", c.trainer.id, c.slot.ref) if week_start(s.start.date()) == week)
    if n < c.trainer.max_per_week:
        return []
    return _tv("TRAINER_WEEKLY_LOAD", f"{c.trainer.name} already has {n} sessions that week (limit "
                                      f"{c.trainer.max_per_week}).", c)


def rule_room_double_booked(snap: Snapshot, c: RoomCtx) -> list[Violation]:
    for s in _owned(snap, "room_id", c.room.id, c.slot.ref):
        if s.status == "scheduled" and s.start < c.slot.end and c.slot.start < s.end:
            return [violation("ROOM_DOUBLE_BOOKED", f"{c.room.name} is already used by {snap.session_label(s)}.",
                              c.slot.index, "room", c.room.id)]
    return []


def rule_room_closed(snap: Snapshot, c: RoomCtx) -> list[Violation]:
    b = blocked(c.room.blocks, c.slot.start)
    if b is None:
        return []
    return [violation("ROOM_CLOSED", f"{c.room.name} is closed {_span(b)}.", c.slot.index, "room", c.room.id)]


def rule_room_capacity(snap: Snapshot, c: RoomCtx) -> list[Violation]:
    if c.capacity <= c.room.capacity:
        return []
    return [violation("ROOM_CAPACITY", f"{c.room.name} has {c.room.capacity} seats, fewer than {c.capacity}.",
                      c.slot.index, "room", c.room.id)]


SLOT_RULES: tuple[Rule, ...] = (rule_off_grid, rule_duration, rule_slot_timing)
TRAINER_RULES: tuple[Rule, ...] = (rule_trainer_inactive, rule_trainer_qualified, rule_trainer_unavailable,
                                   rule_trainer_double_booked, rule_trainer_weekly_load)
ROOM_RULES: tuple[Rule, ...] = (rule_room_closed, rule_room_double_booked, rule_room_capacity)


def _run(rule_list: Iterable[Rule], snap: Snapshot, ctx: Any) -> list[Violation]:
    return [v for rule in rule_list for v in rule(snap, ctx)]


# ---- public helpers for the solver -----------------------------------------------------------

def driver_can_book(snap: Snapshot, driver_id: int, session_ref: SessionRef, plan_course_id: int | None = None,
                    index: int | None = None) -> list[Violation]:
    """Every booking violation for this driver on this session, against the snapshot as it stands."""
    driver, session = snap.drivers.get(driver_id), snap.sessions.get(session_ref)
    out: list[Violation] = []
    if driver is None:
        out.append(violation("UNKNOWN_DRIVER", f"There is no driver with id {driver_id}.", index, "driver",
                             driver_id))
    if session is None:
        out.append(violation("UNKNOWN_SESSION", f"There is no session {session_ref}.", index, "session",
                             session_ref))
    if out:
        return out
    return _run(BOOKING_RULES, snap, BookCtx(driver, session, plan_course_id, index))


def trainer_can_run(snap: Snapshot, trainer_id: int, slot: Slot) -> list[Violation]:
    """Slot rules (grid, duration, lead time) plus trainer rules for running this slot."""
    trainer = snap.trainers.get(trainer_id)
    if trainer is None:
        return [violation("UNKNOWN_TRAINER", f"There is no trainer with id {trainer_id}.", slot.index, "trainer",
                          trainer_id)]
    ctx = TrainerCtx(trainer, slot)
    return _run(SLOT_RULES, snap, ctx) + _run(TRAINER_RULES, snap, ctx)


def room_can_host(snap: Snapshot, room_id: int, slot: Slot, capacity: int) -> list[Violation]:
    room = snap.rooms.get(room_id)
    if room is None:
        return [violation("UNKNOWN_ROOM", f"There is no room with id {room_id}.", slot.index, "room", room_id)]
    return _run(ROOM_RULES, snap, RoomCtx(room, slot, capacity))


# ---- applying a plan ---------------------------------------------------------------------------

def _resolve(snap: Snapshot, ref: SessionRef, later_refs: set[str], index: int) -> list[Violation]:
    """Violations for a session reference that does not resolve to a session yet."""
    if ref in snap.sessions:
        return []
    if isinstance(ref, str):
        if ref in later_refs:
            return [violation("BAD_TEMP_REF", f"{ref} is used before the add_session that creates it.", index,
                              "session", ref)]
        if not TEMP_REF.match(ref):
            return [violation("BAD_TEMP_REF", f"'{ref}' is not a session id or a temp ref new:1 to "
                                              f"new:{rules.MAX_NEW_SESSIONS}.", index, "session", ref)]
    return [violation("UNKNOWN_SESSION", f"There is no session {ref}.", index, "session", ref)]


def _apply_enroll(snap: Snapshot, a: EnrollDriver, i: int, course_id: int | None, later: set[str]) -> list[Violation]:
    out = _resolve(snap, a.session_ref, later, i)
    if a.driver_id not in snap.drivers:
        out.insert(0, violation("UNKNOWN_DRIVER", f"There is no driver with id {a.driver_id}.", i, "driver",
                                a.driver_id))
    if out:
        return out
    out = driver_can_book(snap, a.driver_id, a.session_ref, course_id, i)
    snap.book(a.driver_id, a.session_ref)
    return out


def _apply_move(snap: Snapshot, a: MoveDriver, i: int, course_id: int | None, later: set[str]) -> list[Violation]:
    out: list[Violation] = []
    if a.driver_id not in snap.drivers:
        out.append(violation("UNKNOWN_DRIVER", f"There is no driver with id {a.driver_id}.", i, "driver",
                             a.driver_id))
    out += _resolve(snap, a.from_session_id, set(), i) + _resolve(snap, a.to_session_ref, later, i)
    if out:
        return out
    out = move_allowed(snap, a.driver_id, a.from_session_id, a.to_session_ref, course_id, i)
    if _is_booked(snap, a.driver_id, a.from_session_id):
        snap.free(a.driver_id, a.from_session_id)
    snap.book(a.driver_id, a.to_session_ref)
    return out


def _is_booked(snap: Snapshot, driver_id: int, ref: SessionRef) -> bool:
    s = snap.sessions.get(ref)
    return snap.drivers[driver_id].bookings.get(ref) == "booked" and s is not None and s.status == "scheduled"


def move_allowed(snap: Snapshot, driver_id: int, from_ref: SessionRef, to_ref: SessionRef,
                 plan_course_id: int | None = None, index: int | None = None) -> list[Violation]:
    """Every violation for moving this driver from one session to another, against the snapshot as it
    stands. The from-seat is freed only while the to-side is checked, then restored: the snapshot is
    left unchanged. check_plan applies moves through this, so the solver can rely on it."""
    driver, src, dst = snap.drivers.get(driver_id), snap.sessions.get(from_ref), snap.sessions.get(to_ref)
    if driver is None or src is None or dst is None:
        return driver_can_book(snap, driver_id, to_ref if src is not None else from_ref, plan_course_id, index)
    out: list[Violation] = []
    label = snap.session_label(src)
    booked = _is_booked(snap, driver_id, from_ref)
    if not booked:
        out.append(violation("MOVE_NOT_BOOKED", f"{driver.label} is not booked on {label}.", index, "driver",
                             driver.id))
    else:
        out += _timing((src, index), snap, label)
    if src.course_id != dst.course_id:
        out.append(violation("WRONG_COURSE", f"A move must stay in the same course: {label} and "
                                             f"{snap.session_label(dst)} are different courses.", index, "session",
                             dst.ref))
    if booked:
        snap.free(driver_id, from_ref)
    try:
        out += [v for v in driver_can_book(snap, driver_id, to_ref, plan_course_id, index)
                if not (v.code == "WRONG_COURSE" and any(o.code == "WRONG_COURSE" for o in out))]
    finally:
        if booked:
            snap.book(driver_id, from_ref)
    return out


def _apply_add(snap: Snapshot, a: AddSession, i: int, course_id: int | None) -> list[Violation]:
    out: list[Violation] = []
    if not TEMP_REF.match(a.temp_ref):
        out.append(violation("BAD_TEMP_REF", f"'{a.temp_ref}' is not a temp ref new:1 to "
                                             f"new:{rules.MAX_NEW_SESSIONS}.", i, "session", a.temp_ref))
    elif a.temp_ref in snap.sessions:
        out.append(violation("BAD_TEMP_REF", f"{a.temp_ref} is created twice.", i, "session", a.temp_ref))
    if a.course_id not in snap.courses:
        out.append(violation("UNKNOWN_COURSE", f"There is no course with id {a.course_id}.", i, "course",
                             a.course_id))
    slot = Slot(a.course_id, a.start, a.end, a.temp_ref, i)
    trainer = trainer_can_run(snap, a.trainer_id, slot)
    room = room_can_host(snap, a.room_id, slot, a.capacity)
    out += [v for v in trainer + room if v.category in STOP]
    if out:
        return out
    if course_id is not None and a.course_id != course_id:
        want = snap.courses.get(course_id)
        out.append(violation("WRONG_COURSE", f"The new session is not a {want.name if want else 'plan'} session.", i,
                             "session", a.temp_ref))
    out += trainer + room
    snap.add_session(SessionInfo(a.temp_ref, a.course_id, a.trainer_id, a.room_id, a.start, a.end, a.capacity,
                                 "scheduled", is_new=True))
    return out


def _plan_rules(snap: Snapshot, plan: Plan) -> list[Violation]:
    out: list[Violation] = []
    if not plan.actions:
        out.append(violation("EMPTY_PLAN", "The plan has no actions.", entity_type="plan"))
    adds = sum(isinstance(a, AddSession) for a in plan.actions)
    if adds > rules.MAX_NEW_SESSIONS:
        out.append(violation("TOO_MANY_ACTIONS", f"A plan can add at most {rules.MAX_NEW_SESSIONS} sessions, "
                                                 f"this one adds {adds}.", entity_type="plan"))
    if plan.course_id not in snap.courses:
        out.append(violation("UNKNOWN_COURSE", f"There is no course with id {plan.course_id}.", entity_type="course",
                             entity_id=plan.course_id))
    return out


def _small_sessions(snap: Snapshot, plan: Plan) -> list[Violation]:
    out = []
    for i, a in enumerate(plan.actions):
        if isinstance(a, AddSession) and snap.sessions.get(a.temp_ref, None) and snap.sessions[a.temp_ref].is_new:
            n = len(snap.seats.get(a.temp_ref, ()))
            if n < rules.NEW_SESSION_MIN_DRIVERS and not any(
                    isinstance(b, AddSession) and b.temp_ref == a.temp_ref for b in plan.actions[:i]):
                out.append(violation("NEW_SESSION_TOO_SMALL", f"{snap.session_label(snap.sessions[a.temp_ref])} "
                                                              f"has {n} drivers booked by this plan, fewer than "
                                                              f"{rules.NEW_SESSION_MIN_DRIVERS}.", i, "session",
                                     a.temp_ref))
    return out


def evaluate(snap: Snapshot, plan: Plan) -> list[Violation]:
    """Apply the plan to the snapshot in order and return every violation. Mutates the snapshot."""
    out = _plan_rules(snap, plan)
    course_id = plan.course_id if plan.course_id in snap.courses else None
    seen: set[str] = set()
    for i, a in enumerate(plan.actions):
        key = a.model_dump_json()
        if key in seen:
            out.append(violation("DUPLICATE_ACTION", f"Action {i + 1} repeats an earlier action.", i, "plan"))
            continue
        seen.add(key)
        later = {b.temp_ref for b in plan.actions[i + 1:] if isinstance(b, AddSession)}
        if isinstance(a, EnrollDriver):
            out += _apply_enroll(snap, a, i, course_id, later)
        elif isinstance(a, MoveDriver):
            out += _apply_move(snap, a, i, course_id, later)
        else:
            out += _apply_add(snap, a, i, course_id)
    return out + _small_sessions(snap, plan)


def result(violations: list[Violation]) -> CheckResult:
    summary: dict[str, int] = defaultdict(int)
    for v in violations:
        summary[v.category] += 1
    return CheckResult(is_valid=not violations, violations=violations, summary=dict(summary))


def check_plan(db: Session, plan: Plan | dict, now: datetime) -> CheckResult:
    """Check a plan against every rule. Read-only: nothing is added, changed or deleted."""
    parsed = parse_plan(plan)
    if not isinstance(parsed, Plan):
        return result(parsed)
    return result(evaluate(load_snapshot(db, parsed, now), parsed))
