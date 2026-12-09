"""Phase 10 simulator hook: only a sent treatment reminder raises show-up (a simulation assumption)."""

from __future__ import annotations

from sqlalchemy import select

from app.models import Enrollment, Reminder
from app.simulator import rules
from app.simulator.engine import reminder_effect
from tests.test_solver import world  # noqa: F401  (fixture)


def test_hook_changes_show_up_only_for_sent_treatment(db, world):  # noqa: F811
    assert rules.REMINDER_EFFECT == 0.08
    bookings = db.scalars(select(Enrollment).where(Enrollment.status == "booked").order_by(Enrollment.id)).all()
    treated, control, failed, none = bookings[:4]
    for e, group, status in ((treated, "treatment", "sent"), (control, "control", "control"),
                             (failed, "treatment", "failed")):
        db.add(Reminder(driver_id=e.driver_id, session_id=e.session_id, enrollment_id=e.id, text="hi" if
                        group == "treatment" else "", group=group, status=status))
    db.commit()
    assert reminder_effect(db, treated) == rules.REMINDER_EFFECT
    assert reminder_effect(db, control) == 0.0
    assert reminder_effect(db, failed) == 0.0
    assert reminder_effect(db, none) == 0.0
