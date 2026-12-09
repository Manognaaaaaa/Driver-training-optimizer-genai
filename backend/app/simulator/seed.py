"""Seed a reproducible year of training data.

    python -m app.simulator.seed --seed 42 --reset

Same seed gives identical data (see data_hash). All randomness comes from one random.Random(seed)
passed down, plus per-purpose seeded generators (CLAUDE.md rule 11).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import sys
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from sqlalchemy import text, delete, func, select
from sqlalchemy.orm import Session

import app.models  # noqa: F401  (registers tables)
from app.database import Base
from app.models import (
    AuditLog,
    Course,
    Depot,
    Driver,
    Room,
    SimState,
    Trainer,
    TrainerCourse,
    TrainingSession,
    TrainingTarget,
)
from app.simulator import rules
from app.simulator.engine import book_upcoming
from app.simulator.scenarios import scenario_for

KEEP_ON_RESET = {"llm_calls", "llm_cache"}
HASH_SKIP_COLUMNS = {"created_at", "updated_at"}


@dataclass
class SeedSummary:
    seed: int
    depots: int
    rooms: int
    courses: int
    trainers: int
    drivers: int
    sessions: int
    bookings: int


# ---- reset and hash -------------------------------------------------------------------------

def clear_simulation_data(db: Session) -> None:
    """Delete all domain, planning and audit rows. LLM call logs and the LLM cache are kept.

    On Postgres the id counters restart too, so a reset gives the same ids as a fresh database, as SQLite
    does (rule 11: same seed, same data)."""
    tables = [t for t in reversed(Base.metadata.sorted_tables) if t.name not in KEEP_ON_RESET]
    if db.get_bind().dialect.name == "postgresql":
        names = ", ".join(f'"{t.name}"' for t in tables)
        db.execute(text(f"TRUNCATE {names} RESTART IDENTITY"))
    else:
        for table in tables:
            db.execute(delete(table))
    db.flush()


def has_data(db: Session) -> bool:
    return (db.scalar(select(func.count()).select_from(Driver)) or 0) > 0


def data_hash(db: Session, tables: list[str] | None = None) -> str:
    """sha256 over every row of the given tables (default: all except LLM tables), sorted,
    leaving out wall-clock created_at/updated_at."""
    digest = hashlib.sha256()
    names = tables or sorted(t.name for t in Base.metadata.sorted_tables if t.name not in KEEP_ON_RESET)
    for name in sorted(names):
        table = Base.metadata.tables[name]
        cols = [c for c in table.columns if c.name not in HASH_SKIP_COLUMNS]
        rows = [json.dumps([_plain(v) for v in row], default=str) for row in db.execute(select(*cols))]
        digest.update(name.encode())
        for line in sorted(rows):
            digest.update(line.encode())
    return digest.hexdigest()


def _plain(value):
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, dict | list):
        return json.dumps(value, sort_keys=True, default=str)
    return value


# ---- builders -------------------------------------------------------------------------------

def _qualifications(rng: random.Random, trainer_count: int) -> list[list[str]]:
    codes = [c.code for c in rules.COURSES]
    lo, hi = rules.TRAINER_COURSES_RANGE
    quals = [sorted(rng.sample(codes, rng.randint(lo, hi))) for _ in range(trainer_count)]
    while True:
        counts = {c: sum(c in q for q in quals) for c in codes}
        short = [c for c in codes if counts[c] < rules.MIN_TRAINERS_PER_COURSE]
        if not short:
            return quals
        code = short[0]
        options = [i for i, q in enumerate(quals) if code not in q and len(q) < hi]
        options = options or [i for i, q in enumerate(quals) if code not in q]
        pick = rng.choice(options)
        quals[pick] = sorted(quals[pick] + [code])


def _driver_names(rng: random.Random, count: int) -> list[tuple[str, str]]:
    """(full name, nationality), unique full names."""
    nats = list(rules.NATIONALITIES)
    weights = [rules.NATIONALITIES[n]["weight"] for n in nats]
    used: set[str] = set()
    out = []
    while len(out) < count:
        nat = rng.choices(nats, weights)[0]
        spec = rules.NATIONALITIES[nat]
        name = f"{rng.choice(spec['first'])} {rng.choice(spec['last'])}"
        if name in used:
            continue
        used.add(name)
        out.append((name, nat))
    return out


def _hour_plan(rng: random.Random, n: int, shares: dict[int, float]) -> list[int]:
    counts = {h: round(n * s) for h, s in shares.items()}
    hours_sorted = sorted(shares, key=lambda h: -shares[h])
    i = 0
    while sum(counts.values()) != n:  # fix rounding
        h = hours_sorted[i % len(hours_sorted)]
        counts[h] += 1 if sum(counts.values()) < n else -1
        i += 1
    plan = [h for h in sorted(counts) for _ in range(max(counts[h], 0))]
    rng.shuffle(plan)
    return plan


def _build_sessions(
    rng: random.Random,
    courses: dict[str, Course],
    trainers: list[Trainer],
    quals: dict[int, set[str]],
    rooms: list[Room],
    year: int,
) -> list[TrainingSession]:
    days = rules.working_days(year)
    busy: dict[tuple[str, int, date], list[tuple[datetime, datetime]]] = defaultdict(list)
    weekly_load: dict[tuple[int, int], int] = defaultdict(int)
    out: list[TrainingSession] = []

    def free(kind: str, rid: int, start: datetime, end: datetime) -> bool:
        return all(not (s < end and start < e) for s, e in busy[(kind, rid, start.date())])

    for cdef in rules.COURSES:
        course = courses[cdef.code]
        scenario = scenario_for(cdef.code)
        n = scenario.sessions_per_year
        hours = _hour_plan(rng, n, scenario.hour_shares)
        qualified = [t for t in trainers if cdef.code in quals[t.id]]
        fitting_rooms = [r for r in rooms if r.capacity >= cdef.default_capacity]
        for i in range(n):
            target = int((i + 0.5) * len(days) / n)
            placed = False
            for offset in (0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5):
                idx = target + offset
                if not 0 <= idx < len(days):
                    continue
                for hour in [hours[i]] + [h for h in rules.SLOT_HOURS if h != hours[i]]:
                    start = datetime.combine(days[idx], time(hour, 0))
                    end = start + timedelta(hours=cdef.duration_hours)
                    week = days[idx].isocalendar()[1]
                    t_opts = [t for t in qualified
                              if free("trainer", t.id, start, end) and weekly_load[(t.id, week)] < t.max_sessions_per_week]
                    r_opts = [r for r in fitting_rooms if free("room", r.id, start, end)]
                    if not t_opts or not r_opts:
                        continue
                    trainer, room = rng.choice(t_opts), rng.choice(r_opts)
                    busy[("trainer", trainer.id, start.date())].append((start, end))
                    busy[("room", room.id, start.date())].append((start, end))
                    weekly_load[(trainer.id, week)] += 1
                    out.append(TrainingSession(
                        course_id=course.id, trainer_id=trainer.id, room_id=room.id, start=start, end=end,
                        capacity=cdef.default_capacity, status="scheduled", source="seed",
                    ))
                    placed = True
                    break
                if placed:
                    break
            if not placed:
                raise RuntimeError(f"Could not place session {i + 1} for {cdef.name}")
    out.sort(key=lambda s: (s.start, s.course_id))
    return out


# ---- main entry -----------------------------------------------------------------------------

def seed_database(db: Session, seed: int, reset: bool = False) -> SeedSummary:
    if has_data(db):
        if not reset:
            raise RuntimeError("The database already has data. Use --reset to replace it.")
        clear_simulation_data(db)

    rng = random.Random(seed)
    year = rules.SIM_YEAR
    start_of_year = datetime(year, 1, 1)

    depots = {name: Depot(name=name) for name in rules.DEPOTS}
    db.add_all(depots.values())
    db.flush()

    rooms = [Room(name=n, depot_id=depots[d].id, capacity=c) for n, d, c in rules.ROOMS]
    courses = {
        c.code: Course(code=c.code, name=c.name, duration_hours=c.duration_hours,
                       default_capacity=c.default_capacity, is_mandatory=c.is_mandatory)
        for c in rules.COURSES
    }
    trainers = [Trainer(name=n, max_sessions_per_week=rules.TRAINER_MAX_SESSIONS_PER_WEEK)
                for n in rules.TRAINER_NAMES[: rules.TRAINER_COUNT]]
    db.add_all([*rooms, *courses.values(), *trainers])
    db.flush()

    db.add_all(TrainingTarget(course_id=courses[c.code].id, year=year, target_completions=c.yearly_target)
               for c in rules.COURSES)

    quals = {}
    for trainer, codes in zip(trainers, _qualifications(rng, len(trainers)), strict=True):
        quals[trainer.id] = set(codes)
        db.add_all(TrainerCourse(trainer_id=trainer.id, course_id=courses[c].id) for c in codes)

    hire_start = date(rules.HIRE_YEARS[0], 1, 1)
    hire_span = (date(rules.HIRE_YEARS[1], 12, 31) - hire_start).days
    depot_names = list(rules.DEPOTS)
    for n, (name, nationality) in enumerate(_driver_names(rng, rules.DRIVER_COUNT), start=1):
        db.add(Driver(
            employee_code=f"D{n:04d}",
            name=name,
            nationality=nationality,
            shift=rng.choices(rules.SHIFTS, rules.SHIFT_WEIGHTS)[0],
            depot_id=depots[rng.choices(depot_names, rules.DEPOT_WEIGHTS)[0]].id,
            hire_date=hire_start + timedelta(days=rng.randint(0, hire_span)),
            is_active=rng.random() >= rules.INACTIVE_SHARE,
        ))
    db.flush()

    sessions = _build_sessions(rng, courses, trainers, quals, rooms, year)
    db.add_all(sessions)
    db.add(SimState(id=1, now=start_of_year, started_at=start_of_year, seed=seed))
    db.flush()

    made = book_upcoming(db, start_of_year, rules.SEED_BOOKING_DAYS, random.Random(f"{seed}:seed-booking"))
    db.add(AuditLog(actor="simulator", action="seed", details={"seed": seed, "sessions": len(sessions),
                    "bookings": sum(made.values())}, sim_time=start_of_year))
    db.commit()

    return SeedSummary(
        seed=seed, depots=len(depots), rooms=len(rooms), courses=len(courses), trainers=len(trainers),
        drivers=rules.DRIVER_COUNT, sessions=len(sessions), bookings=sum(made.values()),
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Seed a reproducible year of training data.")
    parser.add_argument("--seed", type=int, default=None, help="Random seed (default: SEED from .env)")
    parser.add_argument("--reset", action="store_true", help="Delete existing simulation data first")
    args = parser.parse_args(argv)

    from app.config import get_settings
    from app.database import SessionLocal, engine

    seed = args.seed if args.seed is not None else get_settings().SEED
    Base.metadata.create_all(engine)
    with SessionLocal() as db:
        try:
            s = seed_database(db, seed, reset=args.reset)
        except RuntimeError as exc:
            print(exc)
            return 1
        print(f"Seeded with seed {s.seed}: {s.depots} depots, {s.rooms} rooms, {s.courses} courses, "
              f"{s.trainers} trainers, {s.drivers} drivers, {s.sessions} sessions, {s.bookings} bookings.")
        print(f"Data hash: {data_hash(db)[:16]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
