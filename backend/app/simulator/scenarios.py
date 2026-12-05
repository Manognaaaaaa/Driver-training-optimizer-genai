"""Built-in scenarios: each course gets a session calendar shaped so the year is imperfect.

capacity_gap   - too few sessions for the target.
attendance_gap - mostly 09:00 sessions while the eligible pool is night and rotating drivers.
pool_gap       - target close to the number of eligible drivers.
healthy        - on track.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Scenario:
    name: str
    sessions_per_year: int
    # Share of sessions starting at each slot hour.
    hour_shares: dict[int, float]
    description: str


MIXED_HOURS = {9: 0.30, 14: 0.40, 18: 0.30}

SCENARIOS: dict[str, Scenario] = {
    "DD": Scenario("healthy", 40, MIXED_HOURS, "Enough sessions at mixed times."),
    "CS": Scenario("healthy", 36, MIXED_HOURS, "Enough sessions at mixed times."),
    "EV": Scenario("healthy", 30, MIXED_HOURS, "Smaller target with enough sessions."),
    "FA": Scenario("capacity_gap", 18, MIXED_HOURS, "Total seats in the year are below the target."),
    "FE": Scenario(
        "attendance_gap", 18, {9: 0.80, 14: 0.10, 18: 0.10},
        "Mostly 09:00 sessions for a pool of night and rotating drivers.",
    ),
    "HZ": Scenario("pool_gap", 16, MIXED_HOURS, "Target is close to the number of eligible drivers."),
}


def scenario_for(course_code: str) -> Scenario:
    return SCENARIOS[course_code]
