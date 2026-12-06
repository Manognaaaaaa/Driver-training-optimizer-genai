"""Resolver (Phase 8): parsed disruption events become records, affected sessions and a preview.

Plain code, no LLM. Names are matched with rapidfuzz WRatio:
- resolved: the best score is at least 90 and leads the next one by at least 10
- needs_confirmation: the best score is 70 to 90, or two are too close (top 3 offered)
- unresolved: below 70

A name typed exactly (or a room's exact short form) that fits one record resolves at once.
People also match on a first name alone ("Ahmed" is 95 for a single Ahmed; two Ahmeds tie).
Rooms also match on short forms built from the depot and the room's own word ("Quoz A", "AQ B",
"Jebel Ali training").

The output is plain dicts (stored in disruption_events.resolution and sent to the UI). It has
names, readable labels and record keys, and never nationality. Nothing here writes to the database.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from itertools import product
from typing import Any

from rapidfuzz import fuzz, utils
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Course, Depot, Driver, Enrollment, Room, Trainer, TrainingSession
from app.services.disruption_apply import ApplyEvent
from app.simulator import rules

RESOLVED_MIN = 90.0
LEAD_MIN = 10.0
CONFIRM_MIN = 70.0
FIRST_NAME_SCORE = 95.0
TOP_N = 3

ENTITY_FOR = {"trainer_absent": "trainer", "room_closed": "room", "driver_absent": "driver",
              "session_cancelled": "course"}
NAME_FIELD = {"trainer": "trainer_name", "room": "room_name", "driver": "driver_name", "course": "course_name"}
KIND_LABEL = {"trainer_absent": "Trainer", "room_closed": "Room", "driver_absent": "Driver",
              "session_cancelled": "Session", "other": "Other"}


def when(dt: datetime) -> str:
    return f"{dt:%a} {dt.day} {dt:%b}, {dt:%H:%M}"


def day_text(d: date) -> str:
    return f"{d:%a} {d.day} {d:%b}"


def span_text(a: date, b: date) -> str:
    return day_text(a) if a == b else f"{day_text(a)} to {day_text(b)}"


# ---- name matching ---------------------------------------------------------------------------

@dataclass
class Option:
    key: int
    name: str
    label: str
    aliases: list[str] = field(default_factory=list)


@dataclass
class Match:
    status: str                         # resolved | needs_confirmation | unresolved
    query: str | None
    chosen: Option | None = None
    candidates: list[tuple[Option, float]] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {"status": self.status, "query": self.query,
                "chosen": {"key": self.chosen.key, "label": self.chosen.label} if self.chosen else None,
                "candidates": [{"key": o.key, "label": o.label, "score": round(s, 1)} for o, s in self.candidates]}


def _score(query: str, option: Option, person: bool) -> float:
    q = utils.default_process(query)
    best = max(fuzz.WRatio(q, utils.default_process(t)) for t in [option.name, *option.aliases])
    if person and q and " " not in q and q == utils.default_process(option.name.split()[0]):
        best = max(best, FIRST_NAME_SCORE)
    return float(best)


def match_name(query: str | None, options: list[Option], person: bool = False) -> Match:
    if not query or not query.strip():
        return Match("unresolved", query)
    scored = sorted(((o, _score(query, o, person)) for o in options), key=lambda x: (-x[1], x[0].name))
    if not scored:
        return Match("unresolved", query)
    q = utils.default_process(query)
    exact = [o for o in options if q in {utils.default_process(t) for t in [o.name, *o.aliases]}]
    if len(exact) == 1:                       # the exact name or short form of one record
        return Match("resolved", query, exact[0], [(exact[0], 100.0)])
    top = scored[0][1]
    second = scored[1][1] if len(scored) > 1 else 0.0
    if top >= RESOLVED_MIN and top - second >= LEAD_MIN:
        return Match("resolved", query, scored[0][0], scored[:1])
    if top >= CONFIRM_MIN:
        return Match("needs_confirmation", query, None, [x for x in scored[:TOP_N] if x[1] >= CONFIRM_MIN - 20])
    return Match("unresolved", query, None, [x for x in scored[:TOP_N] if x[1] >= 60])


def _initials(words: list[str]) -> str:
    return "".join(w[0] for w in words).upper()


def room_aliases(room_name: str, depot_name: str, rooms_in_depot: int) -> list[str]:
    """Short forms from the depot and the room's own words: 'Quoz A', 'AQ A', 'Jebel Ali training'."""
    words = depot_name.split()
    depot_forms = {depot_name, _initials(words)}
    if words[0].lower() == "al" and len(words) > 1:
        depot_forms.add(" ".join(words[1:]))
    rest = room_name[len(depot_name):].strip() if room_name.startswith(depot_name) else room_name
    rest_words = rest.split()
    own = {rest}
    if rest_words and len(rest_words[-1]) == 1:          # "Room A" -> "A"
        own.add(rest_words[-1])
    elif rest_words:                                      # "Training Room" -> "training"
        own.add(rest_words[0].lower())
    aliases = {f"{d} {o}" for d, o in product(depot_forms, own)}
    if rooms_in_depot == 1:
        aliases |= depot_forms
    return sorted(aliases - {room_name})


def options_for(db: Session, kind: str) -> list[Option]:
    if kind == "trainer":
        return [Option(t.id, t.name, t.name) for t in db.scalars(select(Trainer).where(Trainer.is_active.is_(True)))]
    if kind == "course":
        return [Option(c.id, c.name, c.name, [c.code]) for c in db.scalars(select(Course))]
    if kind == "room":
        rows = db.execute(select(Room, Depot.name).join(Depot, Depot.id == Room.depot_id)).all()
        per_depot: dict[str, int] = {}
        for _, depot in rows:
            per_depot[depot] = per_depot.get(depot, 0) + 1
        return [Option(r.id, r.name, r.name, room_aliases(r.name, depot, per_depot[depot])) for r, depot in rows]
    rows = db.execute(select(Driver, Depot.name).join(Depot, Depot.id == Driver.depot_id)
                      .where(Driver.is_active.is_(True))).all()
    return [Option(d.id, d.name, f"{d.name} ({d.employee_code}, {depot}, {d.shift} shift)", [d.employee_code])
            for d, depot in rows]


def option_by_key(db: Session, kind: str, key: int) -> Option | None:
    return next((o for o in options_for(db, kind) if o.key == key), None)


# ---- events -----------------------------------------------------------------------------------

@dataclass
class EventInput:
    """What a trainer (or the parser) said, plus any record the trainer picked. Stored as JSON."""
    event_type: str
    trainer_name: str | None = None
    room_name: str | None = None
    course_name: str | None = None
    driver_name: str | None = None
    start_date: date | None = None
    end_date: date | None = None
    time_of_day: str | None = None
    confidence: float | None = None
    note: str | None = None
    key: int | None = None                        # a picked trainer, room, driver or course
    session_keys: list[int] | None = None         # picked sessions (session_cancelled)
    skip: bool = False

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> EventInput:
        known = {k: d.get(k) for k in cls.__dataclass_fields__ if k in d}
        for k in ("start_date", "end_date"):
            if isinstance(known.get(k), str):
                known[k] = date.fromisoformat(known[k])
        known["skip"] = bool(known.get("skip"))
        return cls(**known)

    def to_dict(self) -> dict[str, Any]:
        out = {k: getattr(self, k) for k in self.__dataclass_fields__}
        for k in ("start_date", "end_date"):
            out[k] = out[k].isoformat() if out[k] else None
        return out


@dataclass
class Resolved:
    index: int
    input: EventInput
    status: str                                   # resolved | needs_confirmation | unresolved | unsupported | skipped
    match: Match | None = None
    entity: Option | None = None
    start_date: date | None = None
    end_date: date | None = None
    time_of_day: str | None = None
    sessions: list[dict[str, Any]] = field(default_factory=list)
    session_candidates: list[dict[str, Any]] = field(default_factory=list)
    enrollment_keys: list[int] = field(default_factory=list)
    bookings: int = 0
    summary: str = ""
    effect: str = ""
    message: str | None = None
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "index": self.index, "event_type": self.input.event_type, "status": self.status,
            "input": self.input.to_dict(), "match": self.match.to_dict() if self.match else None,
            "entity": {"key": self.entity.key, "label": self.entity.label} if self.entity else None,
            "start_date": self.start_date.isoformat() if self.start_date else None,
            "end_date": self.end_date.isoformat() if self.end_date else None,
            "time_of_day": self.time_of_day, "sessions": self.sessions,
            "session_candidates": self.session_candidates, "enrollment_keys": self.enrollment_keys,
            "n_sessions": len(self.sessions), "n_bookings": self.bookings, "summary": self.summary,
            "effect": self.effect, "message": self.message, "warnings": self.warnings,
        }

    def to_apply(self) -> ApplyEvent:
        e = self.input.event_type
        key = self.entity.key if self.entity else None
        return ApplyEvent(
            event_type=e, start_date=self.start_date, end_date=self.end_date, time_of_day=self.time_of_day,
            session_ids=[] if e == "driver_absent" else [s["key"] for s in self.sessions],
            enrollment_ids=list(self.enrollment_keys),
            trainer_id=key if e == "trainer_absent" else None, room_id=key if e == "room_closed" else None,
            driver_id=key if e == "driver_absent" else None, note=self.input.note)


def _booked_counts(db: Session, session_ids: list[int]) -> dict[int, int]:
    if not session_ids:
        return {}
    rows = db.execute(select(Enrollment.session_id, func.count()).where(
        Enrollment.session_id.in_(session_ids), Enrollment.status == "booked").group_by(Enrollment.session_id))
    return dict(rows.all())


def session_rows(db: Session, sessions: list[TrainingSession], now: datetime) -> list[dict[str, Any]]:
    counts = _booked_counts(db, [s.id for s in sessions])
    names = {
        "course": dict(db.execute(select(Course.id, Course.name)).all()),
        "trainer": dict(db.execute(select(Trainer.id, Trainer.name)).all()),
        "room": dict(db.execute(select(Room.id, Room.name)).all()),
    }
    lead = now + timedelta(hours=rules.LEAD_TIME_HOURS)
    return [{"key": s.id, "label": f"{names['course'][s.course_id]}, {when(s.start)}",
             "course": names["course"][s.course_id], "trainer": names["trainer"][s.trainer_id],
             "room": names["room"][s.room_id], "start": s.start.isoformat(timespec="minutes"),
             "booked": counts.get(s.id, 0), "within_lead_time": s.start < lead}
            for s in sessions]


def _time_filter(rows: list[TrainingSession], time_of_day: str | None) -> list[TrainingSession]:
    if not time_of_day:
        return rows
    return [s for s in rows if rules.time_of_day(s.start.hour) == time_of_day]


def _upcoming(db: Session, now: datetime, first: date, last: date, *where) -> list[TrainingSession]:
    lo = max(now, datetime.combine(first, datetime.min.time()))
    hi = datetime.combine(last + timedelta(days=1), datetime.min.time())
    return list(db.scalars(select(TrainingSession).where(
        TrainingSession.status == "scheduled", TrainingSession.start > now, TrainingSession.start >= lo,
        TrainingSession.start < hi, *where).order_by(TrainingSession.start, TrainingSession.id)))


def _match(db: Session, ev: EventInput, kind: str) -> tuple[Match, Option | None]:
    if ev.key is not None:
        opt = option_by_key(db, kind, ev.key)
        if opt is None:
            return Match("unresolved", None), None
        return Match("resolved", getattr(ev, NAME_FIELD[kind]) or opt.name, opt, [(opt, 100.0)]), opt
    m = match_name(getattr(ev, NAME_FIELD[kind]), options_for(db, kind), person=kind in ("trainer", "driver"))
    return m, m.chosen


def resolve_event(db: Session, ev: EventInput, index: int, now: datetime) -> Resolved:
    today = now.date()
    r = Resolved(index=index, input=ev, status="unresolved")
    tod = ev.time_of_day if ev.time_of_day in ("morning", "afternoon", "evening") else None
    r.time_of_day = tod
    r.start_date = ev.start_date or ev.end_date or today
    r.end_date = max(ev.end_date or r.start_date, r.start_date)
    if ev.start_date is None and ev.end_date is None:
        r.warnings.append("No date was given, so today is used.")
    if ev.skip:
        r.status = "skipped"
        r.summary = f"{KIND_LABEL.get(ev.event_type, 'Event')}: skipped"
        return r
    kind = ENTITY_FOR.get(ev.event_type)
    if kind is None:
        r.status = "unsupported"
        r.message = "This is not a trainer, room, session or driver change. Use the manual form, or skip it."
        r.summary = f"Other: {ev.note or 'not understood'}"
        return r

    r.match, r.entity = _match(db, ev, kind)
    r.status = r.match.status
    if r.end_date < today:
        r.warnings.append("These dates are in the past, so no sessions are affected.")

    span = span_text(r.start_date, r.end_date) + (f" ({tod})" if tod else "")
    if r.entity is None:
        what = getattr(ev, NAME_FIELD[kind]) or "no name given"
        r.message = ("Please pick the right one." if r.status == "needs_confirmation"
                     else f"No {kind} matches \"{what}\". Pick one or skip this event.")
        r.summary = f"{KIND_LABEL[ev.event_type]}: \"{what}\", {span}"
        return r

    name = r.entity.name
    if ev.event_type == "trainer_absent":
        rows = _time_filter(_upcoming(db, now, r.start_date, r.end_date, TrainingSession.trainer_id == r.entity.key), tod)
        r.sessions = session_rows(db, rows, now)
    elif ev.event_type == "room_closed":
        rows = _time_filter(_upcoming(db, now, r.start_date, r.end_date, TrainingSession.room_id == r.entity.key), tod)
        r.sessions = session_rows(db, rows, now)
    elif ev.event_type == "driver_absent":
        rows = _upcoming(db, now, r.start_date, r.end_date)
        ids = [s.id for s in rows]
        enr = list(db.scalars(select(Enrollment).where(Enrollment.driver_id == r.entity.key,
                                                       Enrollment.status == "booked",
                                                       Enrollment.session_id.in_(ids)))) if ids else []
        by_id = {s.id: s for s in rows}
        r.sessions = session_rows(db, [by_id[e.session_id] for e in enr], now)
        r.enrollment_keys = [e.id for e in enr]
    else:  # session_cancelled
        rows = _time_filter(_upcoming(db, now, r.start_date, r.end_date, TrainingSession.course_id == r.entity.key), tod)
        if ev.session_keys:
            picked = set(ev.session_keys)
            chosen = [s for s in rows if s.id in picked]
            if len(chosen) != len(picked):
                r.status = "unresolved"
                r.message = "A picked session is no longer scheduled. Pick again."
            r.sessions = session_rows(db, chosen, now)
        elif len(rows) == 1:
            r.sessions = session_rows(db, rows, now)
        elif len(rows) > 1:
            r.status = "needs_confirmation"
            r.session_candidates = session_rows(db, rows, now)
            r.message = f"{len(rows)} {name} sessions match. Pick the one to cancel."
        else:
            r.status = "unresolved"
            r.message = f"No scheduled {name} session found {span}."
        if r.status == "resolved" and not r.sessions:
            r.status = "unresolved"

    r.bookings = (len(r.enrollment_keys) if ev.event_type == "driver_absent"
                  else sum(s["booked"] for s in r.sessions))
    late = sum(1 for s in r.sessions if s["within_lead_time"])
    if late:
        r.warnings.append(f"{late} affected session{'s start' if late > 1 else ' starts'} within "
                          f"{rules.LEAD_TIME_HOURS} hours.")
    r.summary, r.effect = _texts(r, name, span)
    return r


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def _texts(r: Resolved, name: str, span: str) -> tuple[str, str]:
    e = r.input.event_type
    n, b = len(r.sessions), r.bookings
    if e == "trainer_absent":
        return (f"Trainer: {name}, off {span}, {_plural(n, 'session')} affected, {_plural(b, 'booking')}",
                f"Cancels {_plural(n, 'session')} and {_plural(b, 'booking')}. {name} cannot be given new "
                f"sessions {span}.")
    if e == "room_closed":
        return (f"Room: {name}, closed {span}, {_plural(n, 'session')} affected, {_plural(b, 'booking')}",
                f"Cancels {_plural(n, 'session')} and {_plural(b, 'booking')}. {name} cannot be used for new "
                f"sessions {span}.")
    if e == "driver_absent":
        return (f"Driver: {name}, away {span}, {_plural(b, 'booking')} affected",
                f"Records the absence and cancels {_plural(b, 'booking')}.")
    if r.sessions:
        labels = "; ".join(s["label"] for s in r.sessions)
        return (f"Session: {labels}, {_plural(b, 'booking')}",
                f"Cancels {_plural(n, 'session')} and {_plural(b, 'booking')}.")
    return (f"Session: {name}, {span}", "")


def resolve(db: Session, events: list[EventInput], now: datetime) -> list[Resolved]:
    return [resolve_event(db, ev, i, now) for i, ev in enumerate(events)]


READY = ("resolved", "skipped")


def overall_status(resolved: list[Resolved]) -> str:
    """parsed when every event can be applied as it is, else needs_confirmation."""
    return "parsed" if all(r.status in READY for r in resolved) else "needs_confirmation"
