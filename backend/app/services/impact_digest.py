"""Impact digest: what the strategist LLM is told about one alert.

Counts, rates and plain words only (CLAUDE.md rules 2 and 3): no driver, session or trainer ids, no
names of people, no nationality. Depot names are places and may appear. Built from the same
candidates the solver uses, so "levers possible" matches what a plan can really do.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, datetime
from typing import Any

from sqlalchemy.orm import Session

from app.models import Alert
from app.services.common import sim_now
from app.services.forecasting import forecast_all
from app.simulator import rules
from app.solver.candidates import Candidates, build_candidates
from app.solver.showup import ShowUpModel, build_showup, fit_label


def _r(x: float, n: int = 2) -> float:
    return round(float(x), n)


def reason_text(r: dict[str, Any]) -> str:
    """Python mirror of frontend/src/lib/reasons.ts: one short sentence per forecast reason."""
    c = r.get("code")
    if c == "achieved":
        return f"Target of {r['target']} already met ({r['attended']} so far)."
    if c == "few_sessions":
        return f"Only {r['completed']} sessions finished so far, so the forecast is rough."
    if c == "behind_pace":
        return f"Behind pace: {r['attended']} completions against {r['pace']} expected by now."
    if c == "ahead_of_pace":
        return f"Ahead of pace: {r['attended']} completions against {r['pace']} expected by now."
    if c == "seats_short":
        return f"Only {r['seats_left']} seats left this year for {r['gap']} completions still needed."
    if c == "pool_short":
        return f"Only {r['pool_left']} eligible drivers have not done the course, for {r['gap']} still needed."
    if c == "pool_tight":
        return f"Only {r['pool_left']} eligible drivers left for {r['gap']} still needed."
    if c == "low_show_up":
        return f"Show-up is {r['value']:.0%}, against {r['fleet']:.0%} across all courses."
    if c == "low_fill":
        return f"Only {r['value']:.0%} of seats get booked."
    if c == "projected_short":
        return f"Forecast is {r['projected']} completions by 31 Dec, short of {r['target']}."
    return str(c).replace("_", " ")


def build_digest(db: Session, alert: Alert, candidates: Candidates | None = None,
                 showup: ShowUpModel | None = None, now: datetime | None = None) -> dict[str, Any]:
    now = now or (candidates.now if candidates else sim_now(db))
    showup = showup or build_showup(db, now)
    c = candidates or build_candidates(db, alert, now, showup)
    fc = forecast_all(db, now)[alert.course_id]
    f, p, base = fc.facts, fc.projection, c.baseline

    # drivers: not booked (by shift and depot), placeable, and booked into a slot that clashes
    enroll_drivers = {q.driver_id for q in c.pairs if q.kind == "enroll"}
    move_drivers = {q.driver_id for q in c.pairs if q.kind == "move" and q.gain > 0}
    move_existing = {q.driver_id for q in c.pairs if q.kind == "move" and q.gain > 0 and not isinstance(q.ref, str)}
    by_shift: Counter = Counter()
    by_depot: Counter = Counter()
    booked_clash = 0
    for d, g in c.drivers.items():
        if g.booked_ref is None:
            if d in enroll_drivers:
                by_shift[g.shift] += 1
                by_depot[g.depot] += 1
        else:
            s = c.option(g.booked_ref) if g.booked_ref in {o.ref for o in c.existing} else None
            if s is not None and fit_label(g.shift, s.start, s.end) != "fit":
                booked_clash += 1

    hours = Counter(o.start.hour for o in c.existing)
    existing_fill = [o for o in c.existing if o.free > 0]
    fillable = {q.ref for q in c.pairs if q.kind == "enroll" and not isinstance(q.ref, str)}
    trainer_sessions = sum(c.trainer_week_left.values())
    evening_new = sum(1 for o in c.new if o.evening)
    larger = any(o.capacity_large > o.capacity for o in c.new)

    show_by_slot: dict[str, dict[str, float]] = {}
    ratio = showup.course_ratio(c.course_id)

    def slot_rate(worked: str, h: int) -> float:
        return showup.by_slot.rate((worked, h), showup.fleet_fit) * ratio

    for shift in rules.SHIFTS:
        # rotating drivers work day and night weeks in turn, so they get the average of both
        worked = ("day", "night") if shift == "rotating" else (shift,)
        show_by_slot[shift] = {f"{h:02d}:00": _r(sum(slot_rate(w, h) for w in worked) / len(worked))
                               for h in (14, 18)}

    def lever(ok: bool, why: str, needs: str | None = None) -> dict[str, Any]:
        if not ok:
            return {"possible": False, "why": why}
        return {"possible": True, "needs": needs} if needs else {"possible": True}

    if not existing_fill:
        fill_why = "no existing session in the planning window has a free seat"
    elif all(o.start.hour < 12 for o in existing_fill):
        fill_why = ("every free seat is in a morning session, which clashes with the day shift and is too "
                    "early for night workers")
    else:
        fill_why = "no eligible driver can take any of the free seats"
    weeks_left = max(0, (date(now.year, 12, 31) - now.date()).days // 7)
    return {
        "course": c.course_name,
        "course_hours": c.duration_hours,
        "today": now.strftime("%a %d %b %Y"),
        "weeks_left": weeks_left,
        "target": f.target,
        "attended": f.attended,
        "gap": f.gap,
        "forecast": {"projected": _r(p.projected, 1), "p_hit": _r(p.p_hit), "risk": fc.risk_level,
                     "shortfall_type": fc.shortfall_type},
        "reasons": [reason_text(r) for r in fc.reasons],
        "max_useful_gain": _r(base.shortfall, 1),
        "drivers_left_in_pool": f.pool_left,
        "horizon": {
            "days": f"{(c.horizon[0] - now).days} to {(c.horizon[1] - now).days} days from today",
            "existing_sessions": len(c.existing),
            "existing_by_start": {f"{h:02d}:00": n for h, n in sorted(hours.items())},
            "free_seats": sum(o.free for o in c.existing),
            "booked_seats": sum(o.booked for o in c.existing),
            "sessions_with_free_seats_any_driver_can_take": len(fillable),
            "sessions_with_free_seats": len(existing_fill),
        },
        "drivers": {
            "can_be_enrolled": len(enroll_drivers - {d for d, g in c.drivers.items() if g.booked_ref is not None}),
            "by_shift": dict(sorted(by_shift.items())),
            "by_depot": dict(sorted(by_depot.items())),
            "booked_in_clashing_slot": booked_clash,
            "movable_into_existing_sessions": len(move_existing),
            "movable_only_into_new_sessions": len(move_drivers - move_existing),
        },
        "show_up": {
            "course_rate": _r(base.show),
            "fill_rate": _r(base.fill),
            "fitting_slot_by_shift_and_hour": show_by_slot,
            "slot_clashing_with_shift": _r(showup.by_label.rate("clash", showup.fleet)),
            "night_worker_in_morning": _r(showup.by_label.rate("night_morning", showup.fleet)),
        },
        "capacity": {
            "trainer_sessions_left_in_horizon": trainer_sessions,
            "trainer_hours_left_in_horizon": trainer_sessions * c.duration_hours,
            "new_session_slots_daytime": len(c.new) - evening_new,
            "new_session_slots_evening": evening_new,
            "default_new_session_size": max((o.capacity for o in c.new), default=0),
            "largest_room_size": max((o.capacity_large for o in c.new), default=0),
        },
        "levers_possible": {
            "fill_free_seats": lever(bool(fillable), fill_why),
            "move_to_fitting_shift_slot": lever(bool(move_drivers), "no booked driver gains from a move",
                                                None if move_existing else "add_sessions"),
            "add_sessions": lever(bool(c.new), "no free trainer and room at a slot with 4 or more drivers"),
            "larger_sessions": lever(larger, "no room is larger than the default session size", "add_sessions"),
            "use_evening_slots": lever(evening_new > 0, "no free evening slot", "add_sessions"),
            "prefer_high_show_up": lever(True, ""),
        },
    }
