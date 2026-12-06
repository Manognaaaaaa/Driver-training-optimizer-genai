"""The resolver on seed 42 with the clock on Sun 1 Mar 2026 (the `march` fixture). No LLM."""

from __future__ import annotations

from datetime import date, datetime

import pytest
from sqlalchemy import select

from app.models import Driver, Enrollment, Room, Trainer, TrainingSession
from app.services.resolver import (EventInput, Option, match_name, overall_status, resolve, resolve_event,
                                   room_aliases)

NOW = datetime(2026, 3, 1)


def ev(event_type: str, start=date(2026, 3, 8), end=date(2026, 3, 12), **kw) -> EventInput:
    return EventInput(event_type=event_type, start_date=start, end_date=end, **kw)


def test_match_name_thresholds():
    opts = [Option(1, "Daniel Joseph", "Daniel Joseph"), Option(2, "Danny Jones", "Danny Jones"),
            Option(3, "Layla Karim", "Layla Karim")]
    assert match_name("Daniel Joseph", opts, person=True).status == "resolved"
    assert match_name("Danel Joseph", opts, person=True).chosen.key == 1           # one letter off
    assert match_name("Layla", opts, person=True).chosen.key == 3                   # first name only
    assert match_name("Zork Blah", opts, person=True).status == "unresolved"
    assert match_name("", opts).status == "unresolved"


def test_close_names_need_confirmation_with_three_candidates():
    opts = [Option(i, n, n) for i, n in enumerate(["Ahmed Fathy", "Ahmed Hassan", "Ahmed Saleh", "Omar Ali"])]
    m = match_name("Ahmed", opts, person=True)
    assert m.status == "needs_confirmation" and m.chosen is None
    assert len(m.candidates) == 3 and all(o.name.startswith("Ahmed") for o, _ in m.candidates)


def test_room_aliases_come_from_the_depot_and_the_room_word():
    assert {"Quoz A", "AQ A", "Al Quoz A"} <= set(room_aliases("Al Quoz Room A", "Al Quoz", 2))
    assert {"Jebel Ali training", "Jebel Ali"} <= set(room_aliases("Jebel Ali Training Room", "Jebel Ali", 1))
    assert "Al Quoz" not in room_aliases("Al Quoz Room A", "Al Quoz", 2)      # two rooms there


def test_trainer_first_name_resolves_to_the_trainer_not_a_driver(march):
    r = resolve_event(march, ev("trainer_absent", trainer_name="Ahmed"), 0, NOW)
    assert r.status == "resolved" and r.entity.name == "Ahmed Saleh"


def test_driver_first_name_shared_by_drivers_needs_confirmation(march):
    r = resolve_event(march, ev("driver_absent", driver_name="Ahmed"), 0, NOW)
    assert r.status == "needs_confirmation" and len(r.match.candidates) == 3
    assert all("(D" in c["label"] for c in r.match.to_dict()["candidates"])     # labels carry employee codes


@pytest.mark.parametrize("text,expected", [("Quoz A", "Al Quoz Room A"), ("AQ B", "Al Quoz Room B"),
                                           ("Jebel Ali training", "Jebel Ali Training Room"),
                                           ("Qusais classroom", "Al Qusais Classroom")])
def test_loose_room_names_resolve(march, text, expected):
    r = resolve_event(march, ev("room_closed", room_name=text), 0, NOW)
    assert r.status == "resolved" and r.entity.name == expected


def test_unknown_name_is_unresolved_and_cannot_apply(march):
    r = resolve_event(march, ev("driver_absent", driver_name="Zork Blah"), 0, NOW)
    assert r.status == "unresolved" and r.entity is None and "Zork Blah" in r.message
    assert overall_status([r]) == "needs_confirmation"


def test_trainer_sessions_and_booking_counts(march):
    trainer = march.scalars(select(Trainer).where(Trainer.name == "Daniel Joseph")).one()
    rows = march.scalars(select(TrainingSession).where(
        TrainingSession.trainer_id == trainer.id, TrainingSession.status == "scheduled",
        TrainingSession.start >= datetime(2026, 3, 8), TrainingSession.start < datetime(2026, 3, 13))).all()
    assert rows, "seed 42 gives Daniel Joseph a session that week"
    drivers = march.scalars(select(Driver).limit(3)).all()
    for d in drivers:
        march.add(Enrollment(driver_id=d.id, session_id=rows[0].id, status="booked"))
    march.commit()
    r = resolve_event(march, ev("trainer_absent", trainer_name="Daniel Joseph"), 0, NOW)
    assert [s["key"] for s in r.sessions] == [s.id for s in rows]
    assert r.bookings == 3 and r.sessions[0]["booked"] == 3
    assert r.summary.startswith(f"Trainer: Daniel Joseph, off Sun 8 Mar to Thu 12 Mar, {len(rows)} session")
    assert "nationality" not in str(r.to_dict()).lower()


def test_only_future_sessions_count(march):
    room = march.scalars(select(Room).where(Room.name == "Al Quoz Room B")).one()
    later = datetime(2026, 3, 10)
    r_all = resolve_event(march, ev("room_closed", room_name=room.name), 0, NOW)
    r_late = resolve_event(march, ev("room_closed", room_name=room.name), 0, later)
    assert r_all.sessions and all(datetime.fromisoformat(s["start"]) > later for s in r_late.sessions)
    assert len(r_late.sessions) < len(r_all.sessions)


def test_past_dates_warn(march):
    r = resolve_event(march, ev("room_closed", start=date(2026, 2, 1), end=date(2026, 2, 2), room_name="Quoz A"),
                      0, NOW)
    assert r.sessions == [] and any("past" in w for w in r.warnings)


def test_session_cancelled_picks_one_or_asks(march):
    one = resolve_event(march, ev("session_cancelled", course_name="Fuel Efficiency", time_of_day="morning",
                                  start=date(2026, 3, 12), end=date(2026, 3, 12)), 0, NOW)
    assert one.status == "resolved" and len(one.sessions) == 1 and one.sessions[0]["label"].endswith("09:00")
    many = resolve_event(march, ev("session_cancelled", course_name="Defensive Driving", end=date(2026, 3, 26)), 0, NOW)
    assert many.status == "needs_confirmation" and len(many.session_candidates) > 1
    pick = many.session_candidates[1]["key"]
    chosen = resolve_event(march, ev("session_cancelled", course_name="Defensive Driving", end=date(2026, 3, 26),
                                     session_keys=[pick]), 0, NOW)
    assert chosen.status == "resolved" and [s["key"] for s in chosen.sessions] == [pick]
    none = resolve_event(march, ev("session_cancelled", course_name="Hazmat Awareness", time_of_day="evening",
                                   start=date(2026, 3, 13), end=date(2026, 3, 13)), 0, NOW)   # a Friday
    assert none.status == "unresolved" and "No scheduled" in none.message


def test_driver_absent_lists_only_that_drivers_bookings(march):
    rows = march.scalars(select(TrainingSession).where(TrainingSession.start >= datetime(2026, 3, 8),
                                                       TrainingSession.start < datetime(2026, 3, 13))
                         .order_by(TrainingSession.start)).all()
    d1, d2 = march.scalars(select(Driver).where(Driver.is_active.is_(True)).order_by(Driver.id).limit(2)).all()
    march.add_all([Enrollment(driver_id=d1.id, session_id=rows[0].id), Enrollment(driver_id=d2.id, session_id=rows[0].id),
                   Enrollment(driver_id=d1.id, session_id=rows[-1].id, status="cancelled")])
    march.commit()
    r = resolve_event(march, ev("driver_absent", driver_name=d1.name, key=d1.id), 0, NOW)
    assert r.status == "resolved" and len(r.enrollment_keys) == 1 and r.bookings == 1


def test_picked_key_and_skip_and_other(march):
    t = march.scalars(select(Trainer).where(Trainer.name == "Layla Karim")).one()
    picked = resolve_event(march, ev("trainer_absent", trainer_name="Lay", key=t.id), 0, NOW)
    assert picked.status == "resolved" and picked.entity.key == t.id
    out = resolve(march, [ev("other", note="printer broken"), ev("room_closed", room_name="Quoz A", skip=True)], NOW)
    assert [r.status for r in out] == ["unsupported", "skipped"]
    assert overall_status(out) == "needs_confirmation"
    assert overall_status(out[1:]) == "parsed"
