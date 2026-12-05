"""Synthetic data report: seeds an in-memory database, simulates 26 weeks and describes the data.

    python -m app.simulator.report [--seed 42] [--weeks 26]

Writes docs/synthetic_data_report.md. The development database is never touched.
"""

from __future__ import annotations

import argparse
import sys
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401  (registers tables)
from app.config import BACKEND_DIR
from app.database import Base, enable_sqlite_foreign_keys
from app.models import Course, Depot, Driver, Enrollment, TrainingSession, TrainingTarget
from app.simulator import rules
from app.simulator.clock import get_sim_now
from app.simulator.engine import advance, is_eligible
from app.simulator.scenarios import scenario_for
from app.simulator.seed import KEEP_ON_RESET, seed_database

REPORT_PATH = BACKEND_DIR.parent / "docs" / "synthetic_data_report.md"
SHIFTS = ("day", "rotating", "night")


def memory_session() -> Session:
    eng = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    enable_sqlite_foreign_keys(eng)
    Base.metadata.create_all(eng)
    return sessionmaker(bind=eng, expire_on_commit=False)()


def _pct(x: float | None) -> str:
    return "n/a" if x is None else f"{round(x * 100)}%"


def _rate(a: int, n: int) -> float | None:
    return a / n if n else None


def _table(headers: list[str], rows: list[list[object]]) -> str:
    out = ["| " + " | ".join(headers) + " |", "|" + "---|" * len(headers)]
    out += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
    return "\n".join(out)


def build_report(db: Session, seed: int, weeks: int) -> str:
    now = get_sim_now(db)
    year_fraction = (now.date() - date(now.year, 1, 1)).days / 365

    # ---- counts
    counts = []
    for t in sorted(Base.metadata.sorted_tables, key=lambda t: t.name):
        if t.name in KEEP_ON_RESET:
            continue
        counts.append([f"`{t.name}`", db.scalar(select(func.count()).select_from(t))])

    courses = db.scalars(select(Course).order_by(Course.name)).all()
    cdefs = {c.id: rules.COURSE_BY_CODE[c.code] for c in courses}
    depots = {d.id: d.name for d in db.scalars(select(Depot))}
    targets = dict(db.execute(select(TrainingTarget.course_id, TrainingTarget.target_completions)).all())
    drivers = db.scalars(select(Driver)).all()
    sessions = db.scalars(select(TrainingSession)).all()

    # ---- sessions per course and hour
    per_hour: dict[int, dict[int, int]] = defaultdict(lambda: defaultdict(int))
    seats: dict[int, int] = defaultdict(int)
    status_count: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for s in sessions:
        per_hour[s.course_id][s.start.hour] += 1
        status_count[s.course_id][s.status] += 1
        if s.status != "cancelled":
            seats[s.course_id] += s.capacity
    session_rows = [
        [c.name, *(per_hour[c.id][h] for h in rules.SLOT_HOURS), sum(per_hour[c.id].values()),
         status_count[c.id]["cancelled"], seats[c.id]]
        for c in courses
    ]

    # ---- drivers by shift and depot
    by_sd: dict[tuple[str, str], int] = defaultdict(int)
    for d in drivers:
        by_sd[(d.shift, depots[d.depot_id])] += 1
    depot_names = list(rules.DEPOTS)
    driver_rows = [[s, *(by_sd[(s, dn)] for dn in depot_names), sum(by_sd[(s, dn)] for dn in depot_names)]
                   for s in SHIFTS]
    driver_rows.append(["All", *(sum(by_sd[(s, dn)] for s in SHIFTS) for dn in depot_names), len(drivers)])
    inactive = sum(not d.is_active for d in drivers)

    # ---- show-up by shift and hour
    rows = db.execute(
        select(Enrollment.status, TrainingSession.start, TrainingSession.course_id, Driver.shift)
        .join(TrainingSession, TrainingSession.id == Enrollment.session_id)
        .join(Driver, Driver.id == Enrollment.driver_id)
        .where(Enrollment.status.in_(("attended", "no_show")))
    ).all()
    cell: dict[tuple[str, int], list[int]] = defaultdict(lambda: [0, 0])
    course_att: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    for status, start, course_id, shift in rows:
        hit = status == "attended"
        for key in ((shift, start.hour), (shift, 0), ("all", start.hour), ("all", 0)):
            cell[key][0] += hit
            cell[key][1] += 1
        course_att[course_id][0] += hit
        course_att[course_id][1] += 1
    show_rows = [[s, *(_pct(_rate(*cell[(s, h)])) for h in rules.SLOT_HOURS), _pct(_rate(*cell[(s, 0)])),
                  cell[(s, 0)][1]] for s in (*SHIFTS, "all")]

    # ---- scenarios
    active = [d for d in drivers if d.is_active]
    progress_rows, sentences = [], []
    for c in courses:
        cdef, target = cdefs[c.id], targets.get(c.id, 0)
        attended, done_n = course_att[c.id]
        pool = sum(is_eligible(cdef, depots[d.depot_id], d.shift) for d in active)
        completion = attended / target if target else 0.0
        show = _rate(attended, done_n)
        scen = scenario_for(c.code).name
        progress_rows.append([c.name, scen, target, seats[c.id], pool, attended, _pct(completion), _pct(show)])
        sentences.append(f"- **{c.name}** ({scen}): " + _scenario_sentence(
            scen, c, target, seats[c.id], pool, completion, year_fraction, show, per_hour[c.id], course_att, c.id))

    return f"""# Synthetic data report

Generated by `python -m app.simulator.report --seed {seed} --weeks {weeks}`. It seeds an in-memory
database with seed {seed} and simulates {weeks} weeks, to {now:%a %d %b %Y}. The same seed always gives the
same numbers.

## Row counts after {weeks} weeks

{_table(["Table", "Rows"], counts)}

## Sessions in the year, by course and start time

Cancelled sessions were cancelled by simulated disruptions. Seats count only sessions that were not cancelled.

{_table(["Course", *(f"{h:02d}:00" for h in rules.SLOT_HOURS), "Total", "Cancelled", "Seats"], session_rows)}

## Drivers by shift and depot

{inactive} of {len(drivers)} drivers are inactive.

{_table(["Shift", *depot_names, "Total"], driver_rows)}

## Show-up rate by shift and session start time

Share of finished bookings where the driver attended. Rotating drivers alternate day and night weeks.

{_table(["Shift", *(f"{h:02d}:00" for h in rules.SLOT_HOURS), "All", "Bookings"], show_rows)}

## Courses and scenarios after {weeks} weeks

{_pct(year_fraction)} of the year has passed. The pool is the number of active drivers eligible for the course.

{_table(["Course", "Scenario", "Target", "Seats in year", "Pool", "Completed", "Done", "Show-up"], progress_rows)}

{chr(10).join(sentences)}
"""


def _scenario_sentence(scen, course, target, seats, pool, completion, year_fraction, show,
                       hours, course_att, course_id) -> str:
    if scen == "capacity_gap":
        if seats < target:
            return (f"The year has {seats} seats for a target of {target}, so the target cannot be met "
                    f"even if every seat is filled. Shows up.")
        return f"The year has {seats} seats for a target of {target}. The capacity gap does not show up."
    if scen == "attendance_gap":
        others_a = sum(a for cid, (a, _) in course_att.items() if cid != course_id)
        others_n = sum(n for cid, (_, n) in course_att.items() if cid != course_id)
        other = _rate(others_a, others_n)
        morning = hours[9] / max(1, sum(hours.values()))
        verdict = "Shows up." if show is not None and other is not None and show < other - 0.05 else \
            "The attendance gap does not show up."
        return (f"{_pct(morning)} of its sessions start at 09:00 and its show-up rate is {_pct(show)}, "
                f"against {_pct(other)} for the other courses. {verdict}")
    if scen == "pool_gap":
        need = target / pool if pool else 1.0
        verdict = "Shows up." if need >= 0.85 else "The pool gap does not show up."
        return (f"Only {pool} active drivers are eligible for a target of {target}, so {_pct(need)} of the "
                f"pool must complete it. {verdict}")
    verdict = "On track." if completion >= year_fraction - 0.05 else "Behind, so it is not healthy in this run."
    return f"{_pct(completion)} of the target is done at {_pct(year_fraction)} of the year. {verdict}"


def generate(seed: int = 42, weeks: int = 26, path: Path | None = REPORT_PATH) -> str:
    db = memory_session()
    seed_database(db, seed)
    advance(db, weeks * 7)
    text = build_report(db, seed, weeks)
    if path is not None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    return text


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Write docs/synthetic_data_report.md")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--weeks", type=int, default=26)
    args = parser.parse_args(argv)
    generate(args.seed, args.weeks)
    print(f"Wrote {REPORT_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
