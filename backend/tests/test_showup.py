"""The show-up model: fit rates by shift and hour, lower rates for clashing bookings, course ratio."""

from datetime import datetime

from app.solver.showup import ShowUpModel, _Rate, fit_label


def test_fit_labels():
    # Sun 8 Mar 2026 is ISO week 10 (rotating works days), Mon 9 Mar is week 11 (nights)
    assert fit_label("day", datetime(2026, 3, 8, 9), datetime(2026, 3, 8, 13)) == "clash"
    assert fit_label("day", datetime(2026, 3, 8, 14), datetime(2026, 3, 8, 18)) == "fit"
    assert fit_label("night", datetime(2026, 3, 8, 9), datetime(2026, 3, 8, 13)) == "night_morning"
    assert fit_label("night", datetime(2026, 3, 8, 18), datetime(2026, 3, 8, 22)) == "fit"
    assert fit_label("rotating", datetime(2026, 3, 9, 9), datetime(2026, 3, 9, 13)) == "night_morning"


def _model() -> ShowUpModel:
    slot, label, course = _Rate(), _Rate(), _Rate()
    for _ in range(100):
        slot.add(("day", 14), True)
        label.add("fit", True)
        course.add(1, True)
    for i in range(100):
        label.add("clash", i < 40)
        slot.add(("night", 18), i < 60)
        label.add("fit", i < 60)
        course.add(2, i < 60)
    return ShowUpModel(fleet=0.7, fleet_fit=0.8, by_slot=slot, by_label=label, by_course=course)


def test_predict_uses_fit_rates_shrunk_and_the_course_ratio():
    m = _model()
    day = m.predict(1, "day", datetime(2026, 3, 8, 14), datetime(2026, 3, 8, 18))
    night = m.predict(1, "night", datetime(2026, 3, 8, 18), datetime(2026, 3, 8, 22))
    clash = m.predict(1, "day", datetime(2026, 3, 8, 9), datetime(2026, 3, 8, 13))
    assert day > night > clash
    # course 2 shows up less than course 1 in fitting slots
    assert m.predict(2, "day", datetime(2026, 3, 8, 14), datetime(2026, 3, 8, 18)) < day
    # an unseen slot falls back to the fleet fit rate
    unseen = m.predict(1, "rotating", datetime(2026, 3, 8, 18), datetime(2026, 3, 8, 22))
    assert abs(unseen - min(0.99, 0.8 * m.course_ratio(1))) < 1e-9
