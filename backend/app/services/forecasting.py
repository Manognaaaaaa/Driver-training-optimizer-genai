"""Pipeline forecast: projected year-end completions per course, a 90% range, p_hit, risk and reasons.

projected = attended + booked future seats x show-up + free future seats x fill x show-up

The variance has two parts. Each future seat is one Bernoulli trial (the sum of p(1 - p)), and
the show-up and fill rates themselves are uncertain: they move from week to week and are only
estimated from the weeks so far. The range and p_hit use the normal approximation. The projection is capped by the drivers still eligible.
The math functions are pure so they can be tested on hand-made numbers.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.simulator import rules
from app.services.tracking import CourseFacts, WeekStat, all_facts, year_week_ends


# ---- pure math ------------------------------------------------------------------------------

def ewma(values: list[float], alpha: float = rules.EWMA_ALPHA) -> float | None:
    """Exponentially weighted mean, oldest first. None when there are no values."""
    if not values:
        return None
    s = values[0]
    for v in values[1:]:
        s = alpha * v + (1 - alpha) * s
    return s


def shrink(rate: float | None, n: float, fleet: float, prior: float = rules.SHRINK_PRIOR) -> float:
    """Pull a rate from few observations toward the fleet rate."""
    if rate is None or n <= 0:
        return fleet
    return (n * rate + prior * fleet) / (n + prior)


def normal_cdf(x: float) -> float:
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


@dataclass(frozen=True)
class Projection:
    projected: float
    low: float
    high: float
    p_hit: float
    sd: float
    pool_capped: bool = False   # the seat formula went past the eligible drivers left


def project(attended: int, target: int, booked: int, free: int, show: float, fill: float,
            pool_left: int | None = None, show_var: float = 0.0, fill_var: float = 0.0) -> Projection:
    """Year-end completions with a 90% range and p_hit.

    show_var and fill_var are the variances of the future average rates. The expected future
    completions are show x (booked + free x fill), so by the delta method they add
    (booked + free x fill)^2 x show_var + (free x show)^2 x fill_var to the seat variance.

    Pool cap: no more than attended + pool_left drivers can finish. When the seat formula goes past
    the cap, the projection sits on the cap and the range keeps its width below it (drivers who
    never get a free day or keep missing sessions mean the cap is rarely reached exactly)."""
    q = fill * show
    mean = attended + booked * show + free * q
    var = booked * show * (1 - show) + free * q * (1 - q)
    var += (booked + free * fill) ** 2 * show_var + (free * show) ** 2 * fill_var
    sd = math.sqrt(var)
    ceiling = attended + booked + free
    if pool_left is not None:
        ceiling = min(ceiling, attended + pool_left)
    projected = min(mean, ceiling)
    low = min(max(projected - rules.Z90 * sd, attended), ceiling)
    high = min(max(mean + rules.Z90 * sd, attended), ceiling)
    if attended >= target:
        p_hit = 1.0
    elif ceiling < target:
        p_hit = 0.0
    elif sd == 0:
        p_hit = 1.0 if projected >= target else 0.0
    else:
        p_hit = 1 - normal_cdf((target - 0.5 - projected) / sd)
    capped = pool_left is not None and mean > attended + pool_left
    return Projection(projected=projected, low=low, high=high, p_hit=p_hit, sd=sd, pool_capped=capped)


def risk_level(attended: int, target: int, completed_sessions: int, p_hit: float) -> str:
    if attended >= target:
        return "achieved"
    if completed_sessions < rules.MIN_COMPLETED_SESSIONS:
        return "insufficient_data"
    if p_hit < rules.P_HIT_HIGH:
        return "high"
    if p_hit <= rules.P_HIT_LOW:
        return "medium"
    return "low"


def shortfall_type(risk: str, gap: int, seats_left: int, pool_left: int,
                   pool_capped: bool = False) -> str | None:
    """Why a medium or high risk course is short. Checked in order: pool, capacity, attendance.

    The pool is the cause when there are fewer drivers left than completions needed, or when the
    forecast is held at the pool cap (more seats would not add completions)."""
    if risk not in ("medium", "high"):
        return None
    if pool_left < gap or pool_capped:
        return "pool_gap"
    if seats_left < gap:
        return "capacity_gap"
    return "attendance_gap"


# ---- rates from history ---------------------------------------------------------------------

def show_up_rate(history: list[WeekStat], fleet: float) -> float:
    weeks = [w for w in history if w.finished]
    raw = ewma([w.attended / w.finished for w in weeks])
    return shrink(raw, sum(w.finished for w in weeks), fleet)


def fill_rate(history: list[WeekStat], fleet: float) -> float:
    weeks = [w for w in history if w.seats]
    raw = ewma([w.booked / w.seats for w in weeks])
    return shrink(raw, sum(w.seats for w in weeks), fleet)


def rate_var(rates: list[float], rate: float, weeks_left: int) -> float:
    """Variance of the average rate over the rest of the year.

    The weekly rates spread around the true rate with variance s2. The true rate is estimated from
    the weeks so far (s2 / weeks seen) and the future weeks are their own draw (s2 / weeks left).
    With fewer than 2 weeks there is no spread to measure, so use a binomial guess at the prior."""
    if len(rates) < 2:
        return rate * (1 - rate) / rules.SHRINK_PRIOR
    s2 = float(sum((r - sum(rates) / len(rates)) ** 2 for r in rates) / (len(rates) - 1))
    return s2 * (1 / len(rates) + 1 / max(weeks_left, 1))


def fleet_rates(facts: dict[int, CourseFacts]) -> tuple[float, float]:
    weeks = [w for f in facts.values() for w in f.history]
    finished = sum(w.finished for w in weeks)
    seats = sum(w.seats for w in weeks)
    show = sum(w.attended for w in weeks) / finished if finished else rules.DEFAULT_SHOW_UP
    fill = sum(w.booked for w in weeks) / seats if seats else rules.DEFAULT_FILL
    return show, fill


# ---- reasons --------------------------------------------------------------------------------

def reasons_for(f: CourseFacts, show: float, fill: float, fleet_show: float, p: Projection) -> list[dict[str, Any]]:
    """Structured reasons (code + numbers). The UI turns them into sentences."""
    if f.attended >= f.target:
        return [{"code": "achieved", "attended": f.attended, "target": f.target}]
    out: list[dict[str, Any]] = []
    if f.completed_sessions < rules.MIN_COMPLETED_SESSIONS:
        out.append({"code": "few_sessions", "completed": f.completed_sessions,
                    "needed": rules.MIN_COMPLETED_SESSIONS})
    if f.pace > 0 and f.attended < f.pace * (1 - rules.PACE_BAND):
        out.append({"code": "behind_pace", "attended": f.attended, "pace": round(f.pace)})
    elif f.pace > 0 and f.attended > f.pace * (1 + rules.PACE_BAND):
        out.append({"code": "ahead_of_pace", "attended": f.attended, "pace": round(f.pace)})
    if f.pool_left < f.gap:
        out.append({"code": "pool_short", "pool_left": f.pool_left, "gap": f.gap})
    elif p.pool_capped and p.p_hit <= rules.P_HIT_LOW:   # only worth saying when the course is at risk
        out.append({"code": "pool_tight", "pool_left": f.pool_left, "gap": f.gap})
    if f.seats_left < f.gap:
        out.append({"code": "seats_short", "seats_left": f.seats_left, "gap": f.gap})
    if show < fleet_show - rules.LOW_SHOW_UP_MARGIN:
        out.append({"code": "low_show_up", "value": round(show, 2), "fleet": round(fleet_show, 2)})
    if fill < rules.LOW_FILL:
        out.append({"code": "low_fill", "value": round(fill, 2)})
    if p.projected < f.target:
        out.append({"code": "projected_short", "projected": round(p.projected), "target": f.target})
    return out


# ---- the forecast per course ----------------------------------------------------------------

@dataclass
class CourseForecast:
    facts: CourseFacts
    show_up: float
    fill: float
    fleet_show_up: float
    fleet_fill: float
    projection: Projection
    risk_level: str
    shortfall_type: str | None
    reasons: list[dict[str, Any]] = field(default_factory=list)

    def details(self) -> dict[str, Any]:
        """Numbers stored on snapshots and alerts. Counts only, no driver names or IDs."""
        f, p = self.facts, self.projection
        return {
            "attended": f.attended, "target": f.target, "gap": f.gap, "pace": round(f.pace, 1),
            "projected": round(p.projected, 1), "low": round(p.low, 1), "high": round(p.high, 1),
            "p_hit": round(p.p_hit, 3), "show_up": round(self.show_up, 3), "fill": round(self.fill, 3),
            "booked_future": f.booked_future, "free_future": f.free_future, "pool_left": f.pool_left,
            "completed_sessions": f.completed_sessions, "reasons": self.reasons,
        }


def forecast_from_facts(f: CourseFacts, fleet_show: float, fleet_fill: float,
                        weeks_left: int = 1) -> CourseForecast:
    show = show_up_rate(f.history, fleet_show)
    fill = fill_rate(f.history, fleet_fill)
    show_var = rate_var([w.attended / w.finished for w in f.history if w.finished], show, weeks_left)
    fill_var = rate_var([w.booked / w.seats for w in f.history if w.seats], fill, weeks_left)
    p = project(f.attended, f.target, f.booked_future, f.free_future, show, fill, f.pool_left,
                show_var=show_var, fill_var=fill_var)
    risk = risk_level(f.attended, f.target, f.completed_sessions, p.p_hit)
    return CourseForecast(
        facts=f, show_up=show, fill=fill, fleet_show_up=fleet_show, fleet_fill=fleet_fill, projection=p,
        risk_level=risk, shortfall_type=shortfall_type(risk, f.gap, f.seats_left, f.pool_left, p.pool_capped),
        reasons=reasons_for(f, show, fill, fleet_show, p),
    )


def forecast_all(db: Session, now: datetime) -> dict[int, CourseForecast]:
    facts = all_facts(db, now)
    fleet_show, fleet_fill = fleet_rates(facts)
    weeks_left = sum(1 for we in year_week_ends(rules.SIM_YEAR) if we >= now.date())
    return {cid: forecast_from_facts(f, fleet_show, fleet_fill, weeks_left) for cid, f in facts.items()}
