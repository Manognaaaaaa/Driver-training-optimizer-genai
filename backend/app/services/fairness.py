"""Fairness of plan changes (Phase 12): who carries the burden, by shift, depot and nationality.

Burden per driver in a plan (definitions agreed for this project):
- +1 for each move
- +1 for each new booking (enrol or move target) outside the driver's preferred slot:
  14:00 on a day-shift day (straight after work), 18:00 on a night-shift day (after sleeping)
- +1 for each new booking on a rest day: a day the driver came off a night shift that morning
  (night shift, or rotating in a night week). So every new booking of a night-shift driver counts here.

Per group: burden share / share of the eligible pool (active drivers who have not completed the course
this year). A ratio above FLAG_RATIO is flagged.

Nationality is read here, in code, and nowhere else. It is never put in a prompt (CLAUDE.md rule 3).
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Alert, AuditLog, Course, Depot, Driver, Enrollment, Plan, PlannerRun, TrainingSession
from app.simulator.engine import shift_on

FLAG_RATIO = 1.25
GROUP_TYPES = ("shift", "depot", "nationality")
PREFERRED_HOUR = {"day": 14, "night": 18}


@dataclass(frozen=True)
class DriverInfo:
    id: int
    shift: str
    depot: str
    nationality: str

    def group(self, kind: str) -> str:
        return getattr(self, kind)


@dataclass
class Burden:
    moves: int = 0
    off_slot: int = 0
    rest_day: int = 0

    @property
    def total(self) -> int:
        return self.moves + self.off_slot + self.rest_day


def preferred_hour(shift: str, day: date) -> int:
    return PREFERRED_HOUR[shift_on(shift, day)]


def is_rest_day(shift: str, day: date) -> bool:
    """The driver came off a night shift that morning (the shift began the evening before)."""
    return shift_on(shift, day - timedelta(days=1)) == "night"


def plan_burden(actions: list[dict[str, Any]], drivers: dict[int, DriverInfo],
                session_start: dict[int, datetime]) -> dict[int, Burden]:
    """Burden per driver for one plan. `session_start` gives existing sessions; new ones come from the plan."""
    new_starts = {a["temp_ref"]: _dt(a["start"]) for a in actions if a.get("type") == "add_session"}
    out: dict[int, Burden] = defaultdict(Burden)
    for a in actions:
        kind = a.get("type")
        if kind not in ("enroll_driver", "move_driver"):
            continue
        d = drivers.get(a["driver_id"])
        if d is None:
            continue
        b = out[d.id]
        if kind == "move_driver":
            b.moves += 1
        ref = a.get("session_ref") if kind == "enroll_driver" else a.get("to_session_ref")
        start = new_starts.get(ref) if isinstance(ref, str) else session_start.get(ref)
        if start is None:
            continue
        if start.hour != preferred_hour(d.shift, start.date()):
            b.off_slot += 1
        if is_rest_day(d.shift, start.date()):
            b.rest_day += 1
    return dict(out)


def _dt(v: Any) -> datetime:
    return v if isinstance(v, datetime) else datetime.fromisoformat(str(v))


def group_table(burden: dict[str, float], pool: dict[str, float]) -> list[dict[str, Any]]:
    """Burden share against pool share per group, with the disparity ratio and the flag."""
    total_b, total_p = sum(burden.values()), sum(pool.values())
    rows = []
    for g in sorted(set(pool) | set(burden)):
        b, p = burden.get(g, 0.0), pool.get(g, 0.0)
        b_share = b / total_b if total_b else None
        p_share = p / total_p if total_p else None
        ratio = b_share / p_share if b_share is not None and p_share else None
        rows.append({"group": g, "burden": round(b, 2), "pool": round(p, 2),
                     "burden_share": _r(b_share), "pool_share": _r(p_share), "ratio": _r(ratio),
                     "flag": ratio is not None and ratio > FLAG_RATIO and b > 0})
    return rows


def _r(x: float | None) -> float | None:
    return round(x, 4) if x is not None else None


# ---- reading the database ------------------------------------------------------------------------

def driver_infos(db: Session) -> dict[int, DriverInfo]:
    depots = {d.id: d.name for d in db.scalars(select(Depot))}
    return {d.id: DriverInfo(d.id, d.shift, depots.get(d.depot_id, "?"), d.nationality)
            for d in db.scalars(select(Driver))}


def run_sim_times(db: Session) -> dict[int, datetime]:
    """The simulated time each planner run started (rule 6: plans are dated by the sim clock)."""
    rows = db.execute(select(AuditLog.entity_id, AuditLog.sim_time).where(
        AuditLog.action == "planner_run_started", AuditLog.entity_type == "planner_run")).all()
    return {rid: t for rid, t in rows if t is not None}


def pool_ids(db: Session, course_id: int, at: datetime, drivers: dict[int, DriverInfo]) -> set[int]:
    """Active drivers who had not completed the course this year by `at`."""
    done = set(db.scalars(select(Enrollment.driver_id).join(TrainingSession, TrainingSession.id == Enrollment.session_id)
                          .where(TrainingSession.course_id == course_id, Enrollment.status == "attended",
                                 TrainingSession.start >= datetime(at.year, 1, 1), TrainingSession.start < at)))
    active = set(db.scalars(select(Driver.id).where(Driver.is_active.is_(True))))
    return {i for i in active if i not in done and i in drivers}


def plans_in_scope(db: Session, scope: str, start: date | None, end: date | None) -> list[tuple[Plan, int, int, datetime | None]]:
    """(plan, course id, alert id, sim time of its run) for every plan in scope."""
    stmt = select(Plan, Alert.course_id, Alert.id).join(PlannerRun, PlannerRun.id == Plan.run_id).join(
        Alert, Alert.id == PlannerRun.alert_id)
    if scope == "approved":
        stmt = stmt.where(Plan.status == "approved")
    else:
        stmt = stmt.where(Plan.rank.is_not(None))       # every plan shown to a trainer (top 3 per run)
    times = run_sim_times(db)
    out = []
    for p, course_id, alert_id in db.execute(stmt.order_by(Plan.id)).all():
        t = times.get(p.run_id)
        if start and (t is None or t.date() < start):
            continue
        if end and (t is None or t.date() > end):
            continue
        out.append((p, course_id, alert_id, t))
    return out


def evaluate(db: Session, scope: str = "approved", start: date | None = None, end: date | None = None) -> dict[str, Any]:
    drivers = driver_infos(db)
    courses = {c.id: c.name for c in db.scalars(select(Course))}
    rows = plans_in_scope(db, scope, start, end)
    ref_ids = {a.get(k) for p, *_ in rows for a in p.actions for k in ("session_ref", "to_session_ref")}
    ref_ids = {r for r in ref_ids if isinstance(r, int)}
    starts = dict(db.execute(select(TrainingSession.id, TrainingSession.start)
                             .where(TrainingSession.id.in_(ref_ids))).all()) if ref_ids else {}

    burden = {k: defaultdict(float) for k in GROUP_TYPES}
    pool = {k: defaultdict(float) for k in GROUP_TYPES}
    plans_out = []
    pools_cache: dict[tuple[int, datetime], set[int]] = {}
    for p, course_id, alert_id, t in rows:
        pb = plan_burden(p.actions, drivers, starts)
        at = t or datetime.now()
        key = (course_id, at)
        if key not in pools_cache:
            pools_cache[key] = pool_ids(db, course_id, at, drivers)
        members = pools_cache[key]
        for kind in GROUP_TYPES:
            for i in members:
                pool[kind][drivers[i].group(kind)] += 1
            for i, b in pb.items():
                burden[kind][drivers[i].group(kind)] += b.total
        plan_tables = {k: group_table(_sum_by(pb, drivers, k), _count_by(members, drivers, k))
                       for k in ("shift", "depot")}
        worst = max((r["ratio"] or 0 for rows_ in plan_tables.values() for r in rows_), default=0)
        plans_out.append({
            "plan_id": p.id, "alert_id": alert_id, "course": courses.get(course_id), "status": p.status,
            "tag": p.tag, "rank": p.rank, "sim_time": t, "drivers": len(pb),
            "burden": sum(b.total for b in pb.values()), "moves": sum(b.moves for b in pb.values()),
            "off_slot": sum(b.off_slot for b in pb.values()), "rest_day": sum(b.rest_day for b in pb.values()),
            "pool": len(members), "worst_ratio": round(worst, 4) if worst else None,
        })
    groups = {k: group_table(dict(burden[k]), dict(pool[k])) for k in GROUP_TYPES}
    flagged = [{"type": k, **r} for k in GROUP_TYPES for r in groups[k] if r["flag"]]
    worst = max(((r["ratio"] or 0, k, r["group"]) for k in GROUP_TYPES for r in groups[k]), default=(0, None, None))
    return {
        "scope": scope, "from": start, "to": end, "flag_ratio": FLAG_RATIO,
        "plans": plans_out, "n_plans": len(plans_out),
        "total_burden": sum(pl["burden"] for pl in plans_out),
        "groups": groups, "flagged": flagged,
        "worst": {"ratio": round(worst[0], 4), "type": worst[1], "group": worst[2]} if worst[0] > 0 else None,
    }


def _sum_by(pb: dict[int, Burden], drivers: dict[int, DriverInfo], kind: str) -> dict[str, float]:
    out: dict[str, float] = defaultdict(float)
    for i, b in pb.items():
        out[drivers[i].group(kind)] += b.total
    return dict(out)


def _count_by(ids: set[int], drivers: dict[int, DriverInfo], kind: str) -> dict[str, float]:
    out: dict[str, float] = defaultdict(float)
    for i in ids:
        out[drivers[i].group(kind)] += 1
    return dict(out)


def plan_ratios(db: Session, plan: Plan, course_id: int, at: datetime) -> dict[str, Any]:
    """Shift and depot ratios for one plan, plus the worst nationality ratio as a bare number (for the reviewer:
    nationality group names never leave this module)."""
    drivers = driver_infos(db)
    refs = {a.get("session_ref") for a in plan.actions} | {a.get("to_session_ref") for a in plan.actions}
    refs = {r for r in refs if isinstance(r, int)}
    starts = dict(db.execute(select(TrainingSession.id, TrainingSession.start)
                             .where(TrainingSession.id.in_(refs))).all()) if refs else {}
    pb = plan_burden(plan.actions, drivers, starts)
    members = pool_ids(db, course_id, at, drivers)
    tables = {k: group_table(_sum_by(pb, drivers, k), _count_by(members, drivers, k)) for k in GROUP_TYPES}
    nat = max((r["ratio"] or 0 for r in tables["nationality"]), default=0)
    return {"burden": sum(b.total for b in pb.values()),
            "shift": {r["group"]: r["ratio"] for r in tables["shift"] if r["ratio"] is not None},
            "depot": {r["group"]: r["ratio"] for r in tables["depot"] if r["ratio"] is not None},
            "max_other_group_ratio": round(nat, 2)}
