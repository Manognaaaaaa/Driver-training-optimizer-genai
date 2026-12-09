"""Driver reminders (Phase 10): pick, split, write and measure.

Every simulated Saturday (engine.on_week_end), after the weekly booking:
1. Candidates: booked seats in scheduled sessions starting in the next 7 days whose predicted show-up
   (the app's own model, solver/showup.py) is below rules.REMINDER_THRESHOLD, not reminded before.
2. Split: sorted by booking, shuffled with the seeded day_rng(seed, saturday, "reminders"), half to
   treatment and half to control (an odd one goes to control). Both groups are stored.
3. Write: treatment only, in batches of rules.REMINDER_BATCH_SIZE (llm/reminders.py). Control rows never
   get text and are never sent to the LLM.
4. Audit: one "reminders_sent" row per Saturday with counts and tokens (the weekly token log).

The simulator then adds rules.REMINDER_EFFECT to a treatment driver's show-up probability for that one
session (engine.reminder_effect). That effect is a simulation assumption, not a measured result.

With an LLM call, the current transaction is committed before the first call: the router logs each call in
its own session, and SQLite would otherwise wait on this one's write lock. So an advance that crosses a
Saturday with reminders commits there.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.live.bus import publish_after_commit
from app.llm.reminders import LLMCallFn, ReminderInput, write_batch
from app.models import AuditLog, Course, Depot, Driver, DriverAbsence, Enrollment, LLMCall, Reminder, Room, TrainingSession
from app.services import audit
from app.simulator import rules
from app.simulator.engine import absence_reasons, day_rng, shift_on
from app.solver.showup import build_showup


# ---- selection ---------------------------------------------------------------------------------

@dataclass
class Candidate:
    enrollment: Enrollment
    session: TrainingSession
    driver: Driver
    predicted: float


def find_candidates(db: Session, now: datetime) -> list[Candidate]:
    """Booked seats starting in [now, now + horizon) with predicted show-up below the threshold."""
    until = now + timedelta(days=rules.REMINDER_HORIZON_DAYS)
    reminded = select(Reminder.enrollment_id).where(Reminder.enrollment_id.is_not(None))
    rows = db.execute(
        select(Enrollment, TrainingSession, Driver)
        .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
        .join(Driver, Driver.id == Enrollment.driver_id)
        .where(Enrollment.status == "booked", TrainingSession.status == "scheduled",
               TrainingSession.start >= now, TrainingSession.start < until, Enrollment.id.not_in(reminded))
        .order_by(Enrollment.id)
    ).all()
    if not rows:
        return []
    showup = build_showup(db, now)
    out = []
    for e, s, d in rows:
        p = showup.predict(s.course_id, d.shift, s.start, s.end)
        if p < rules.REMINDER_THRESHOLD:
            out.append(Candidate(e, s, d, round(p, 4)))
    return out


def split(candidates: list[Candidate], rng: random.Random) -> tuple[list[Candidate], list[Candidate]]:
    """Seeded half and half. Returns (treatment, control); an odd one goes to control."""
    order = sorted(candidates, key=lambda c: c.enrollment.id)
    rng.shuffle(order)
    half = len(order) // 2
    return order[:half], order[half:]


# ---- writer inputs -----------------------------------------------------------------------------

def _absence_categories() -> dict[str, str]:
    return {text: category for text, category in absence_reasons()}


def writer_inputs(db: Session, rows: list[Reminder], now: datetime) -> list[ReminderInput]:
    """One ReminderInput per treatment row, keyed by its position in `rows` (never a database id)."""
    categories = _absence_categories()
    rooms = {r.id: r for r in db.scalars(select(Room))}
    depots = {d.id: d.name for d in db.scalars(select(Depot))}
    courses = {c.id: c.name for c in db.scalars(select(Course))}
    out = []
    for key, row in enumerate(rows):
        s = db.get(TrainingSession, row.session_id)
        d = db.get(Driver, row.driver_id)
        room = rooms.get(s.room_id)
        last = db.scalars(select(DriverAbsence).where(DriverAbsence.driver_id == d.id,
                                                      DriverAbsence.start_date < now.date())
                          .order_by(DriverAbsence.start_date.desc(), DriverAbsence.id.desc()).limit(1)).first()
        day, when_date, when_time = ReminderInput.when(s.start)
        out.append(ReminderInput(
            key=key, first_name=d.name.split()[0], course=courses.get(s.course_id, "training"), day=day,
            date=when_date, time=when_time, room=room.name if room else "the training room",
            depot=depots.get(room.depot_id, "the depot") if room else "the depot", shift=d.shift,
            coming_off_night_shift=shift_on(d.shift, s.start.date()) == "night",
            past_absence=categories.get(last.reason, "other") if last else None))
    return out


# ---- the weekly run ----------------------------------------------------------------------------

@dataclass
class WeeklyResult:
    candidates: int = 0
    treatment: int = 0
    control: int = 0
    llm: int = 0
    template: int = 0
    llm_calls: int = 0
    failed_calls: int = 0
    tokens: int = 0


def run_weekly(db: Session, now: datetime, seed: int, call: LLMCallFn | None) -> WeeklyResult:
    """Pick, split, store and write this week's reminders. `now` is the Sunday 00:00 after the Saturday."""
    db.flush()
    saturday = (now - timedelta(days=1)).date()
    cands = find_candidates(db, now)
    treat, control = split(cands, day_rng(seed, saturday, "reminders"))
    out = WeeklyResult(candidates=len(cands), treatment=len(treat), control=len(control))
    if not cands:
        return out

    def row(c: Candidate, group: str) -> Reminder:
        r = Reminder(driver_id=c.driver.id, session_id=c.session.id, enrollment_id=c.enrollment.id, text="",
                     group=group, status="pending" if group == "treatment" else "control",
                     predicted_show_up=c.predicted, batch_week=saturday, sim_time=now)
        db.add(r)
        return r

    treated = [row(c, "treatment") for c in sorted(treat, key=lambda c: c.enrollment.id)]
    for c in control:
        row(c, "control")
    db.flush()
    if call is not None and treated:
        db.commit()                     # see the module docstring: the router logs in its own session

    batches = []
    size = rules.REMINDER_BATCH_SIZE
    for start in range(0, len(treated), size):
        rows = treated[start:start + size]
        inputs = writer_inputs(db, rows, now)
        result = write_batch(inputs, call, related_id=rows[0].id)
        call_id = None
        if result.llm_called and result.error:
            out.failed_calls += 1                                  # e.g. no API key: templates were used
        elif result.llm_called:
            out.llm_calls += 1
            call_id = db.scalar(select(func.max(LLMCall.id)).where(LLMCall.related_type == "reminder_batch",
                                                                    LLMCall.related_id == rows[0].id))
        out.tokens += result.tokens
        for r, m in zip(rows, result.messages):
            r.text, r.source, r.status = m.text, m.source, "sent"
            r.llm_call_id = call_id if m.source == "llm" else None
            if m.source == "llm":
                out.llm += 1
            else:
                out.template += 1
        batches.append({"size": len(rows), "tokens": result.tokens, "llm": sum(m.source == "llm" for m in
                                                                               result.messages),
                        "error": result.error})
    db.flush()
    audit.record(db, "reminders_sent", "reminder_batch", treated[0].id if treated else None, actor="system",
                 week=saturday, candidates=out.candidates, treatment=out.treatment, control=out.control,
                 llm=out.llm, template=out.template, llm_calls=out.llm_calls, failed_calls=out.failed_calls,
                 tokens=out.tokens,
                 tokens_per_batch=[b["tokens"] for b in batches], batches=batches)
    publish_after_commit(db, "reminders_created", week=saturday, treatment=out.treatment, control=out.control)
    return out


# ---- measurement -------------------------------------------------------------------------------

Z95 = 1.959964


def _rate(attended: int, no_show: int) -> float | None:
    n = attended + no_show
    return attended / n if n else None


def diff_interval(a1: int, n1: int, a2: int, n2: int) -> dict[str, float] | None:
    """Treatment minus control show-up, with a 95% two-proportion z interval. None if a group is empty."""
    if not n1 or not n2:
        return None
    p1, p2 = a1 / n1, a2 / n2
    se = math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)
    d = p1 - p2
    return {"difference": round(d, 4), "low": round(d - Z95 * se, 4), "high": round(d + Z95 * se, 4),
            "se": round(se, 4)}


OUTCOMES = {"attended": "attended", "no_show": "no_show", "booked": "upcoming", "cancelled": "cancelled"}


def summary(db: Session) -> dict[str, Any]:
    rows = db.execute(select(Reminder.group, Enrollment.status, func.count())
                      .join(Enrollment, Enrollment.id == Reminder.enrollment_id)
                      .group_by(Reminder.group, Enrollment.status)).all()
    groups: dict[str, dict[str, Any]] = {}
    for g in ("treatment", "control"):
        counts = {o: 0 for o in OUTCOMES.values()}
        for grp, status, n in rows:
            if grp == g:
                counts[OUTCOMES.get(status, "upcoming")] += n
        total = sum(counts.values())
        rate = _rate(counts["attended"], counts["no_show"])
        groups[g] = {"count": total, **counts, "finished": counts["attended"] + counts["no_show"],
                     "show_up_rate": round(rate, 4) if rate is not None else None}
    t, c = groups["treatment"], groups["control"]
    by_source = dict(db.execute(select(Reminder.source, func.count()).where(Reminder.group == "treatment")
                                .group_by(Reminder.source)).all())
    weeks = []
    for log in db.scalars(select(AuditLog).where(AuditLog.action == "reminders_sent")
                          .order_by(AuditLog.id.desc()).limit(12)):
        d = log.details or {}
        weeks.append({"week": d.get("week"), "candidates": d.get("candidates", 0), "treatment": d.get("treatment", 0),
                      "control": d.get("control", 0), "llm": d.get("llm", 0), "template": d.get("template", 0),
                      "llm_calls": d.get("llm_calls", 0), "failed_calls": d.get("failed_calls", 0),
                      "tokens": d.get("tokens", 0),
                      "tokens_per_batch": d.get("tokens_per_batch", [])})
    return {
        "groups": groups,
        "difference": diff_interval(t["attended"], t["finished"], c["attended"], c["finished"]),
        "configured_effect": rules.REMINDER_EFFECT, "threshold": rules.REMINDER_THRESHOLD,
        "messages": {"llm": by_source.get("llm", 0), "template": by_source.get("template", 0)},
        "weeks": weeks,
    }


def list_reminders(db: Session, limit: int, offset: int, group: str | None, outcome: str | None) -> dict[str, Any]:
    stmt = (select(Reminder, Enrollment.status, Driver, TrainingSession, Course.name)
            .join(Driver, Driver.id == Reminder.driver_id)
            .join(TrainingSession, TrainingSession.id == Reminder.session_id)
            .join(Course, Course.id == TrainingSession.course_id)
            .outerjoin(Enrollment, Enrollment.id == Reminder.enrollment_id))
    if group:
        stmt = stmt.where(Reminder.group == group)
    if outcome:
        statuses = [k for k, v in OUTCOMES.items() if v == outcome]
        stmt = stmt.where(Enrollment.status.in_(statuses))
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = db.execute(stmt.order_by(Reminder.sim_time.desc(), Reminder.id.desc()).limit(limit).offset(offset)).all()
    return {"total": total, "limit": limit, "offset": offset, "items": [{
        "id": r.id, "group": r.group, "status": r.status, "source": r.source, "text": r.text or None,
        "predicted_show_up": r.predicted_show_up, "week": r.batch_week, "sim_time": r.sim_time,
        "driver": {"name": d.name, "employee_code": d.employee_code, "shift": d.shift},
        "course": course, "session_start": s.start, "outcome": OUTCOMES.get(status or "", "upcoming"),
    } for r, status, d, s, course in rows]}
