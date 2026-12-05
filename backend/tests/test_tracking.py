from datetime import date, datetime, timedelta

from sqlalchemy import func, select

from app.models import Course, Enrollment, TrainingSession
from app.services import tracking
from app.simulator import rules
from app.simulator.clock import get_sim_now
from app.simulator.engine import advance
from app.simulator.seed import seed_database

YEAR = rules.SIM_YEAR


def test_week_end_is_the_saturday_on_or_after():
    assert tracking.week_end(date(2026, 1, 1)) == date(2026, 1, 3)   # Thursday
    assert tracking.week_end(date(2026, 1, 3)) == date(2026, 1, 3)   # Saturday
    assert tracking.week_end(date(2026, 1, 4)) == date(2026, 1, 10)  # Sunday


def test_year_week_ends_cover_the_year_and_end_on_31_dec():
    ends = tracking.year_week_ends(YEAR)
    assert ends[0] == date(YEAR, 1, 3)
    assert ends[-1] == date(YEAR, 12, 31)
    assert all(b > a for a, b in zip(ends, ends[1:]))


def test_pace_is_weighted_by_working_days():
    pace = tracking.Pace(YEAR)
    assert pace.share(date(YEAR - 1, 12, 31)) == 0
    assert pace.share(date(YEAR, 12, 31)) == 1
    # Friday and Saturday are not working days, so the share does not move over them.
    assert pace.share(date(YEAR, 1, 8)) == pace.share(date(YEAR, 1, 10))


def test_facts_match_the_database(db):
    seed_database(db, 42)
    advance(db, 38)  # to Sunday 8 Feb, so every finished week is history
    now = get_sim_now(db)
    facts = tracking.all_facts(db, now)
    assert len(facts) == 6

    attended = db.scalar(select(func.count()).select_from(Enrollment).where(Enrollment.status == "attended"))
    assert sum(f.attended for f in facts.values()) == attended

    for course in db.scalars(select(Course)):
        f = facts[course.id]
        assert f.target == rules.COURSE_BY_CODE[course.code].yearly_target
        assert 0 <= f.pool_left <= f.pool_size
        assert f.attended == sum(w.attended for w in f.history)  # all weeks before now are full weeks here
        cap = db.scalar(select(func.coalesce(func.sum(TrainingSession.capacity), 0)).where(
            TrainingSession.course_id == course.id, TrainingSession.status == "scheduled",
            TrainingSession.start >= now))
        assert f.booked_future + f.free_future == cap


def test_weekly_series_is_cumulative_and_stops_at_now():
    now = datetime(YEAR, 1, 18)
    series = tracking.weekly_series(100, {date(YEAR, 1, 5): 3, date(YEAR, 1, 12): 4}, now)
    by_week = {p.week_end: p for p in series}
    assert by_week[date(YEAR, 1, 3)].actual == 0
    assert by_week[date(YEAR, 1, 10)].actual == 3
    assert by_week[date(YEAR, 1, 17)].actual == 7
    assert by_week[date(YEAR, 1, 24)].actual is None
    assert series[-1].pace == 100
    assert all(b.pace >= a.pace for a, b in zip(series, series[1:]))
    assert series[0].pace == round(100 * tracking.Pace(YEAR).share(date(YEAR, 1, 3)), 1)
    assert timedelta(days=7) == by_week[date(YEAR, 1, 10)].week_end - by_week[date(YEAR, 1, 3)].week_end
