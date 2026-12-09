"""Every constant the simulator uses. Change numbers here only (CLAUDE.md section 6).

The legacy booking policy (seed + weekly Saturday run) deliberately ignores the two shift rules
("not on shift during the session" and "night shift cannot start before 12:00"). That is the
careless manual scheduling the app is meant to fix. The Phase 5 checker and solver enforce them.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, time, timedelta

from app.config import get_settings

SIM_YEAR: int = get_settings().SIM_YEAR

# ---- places -------------------------------------------------------------------------------

DEPOTS: tuple[str, ...] = ("Al Quoz", "Jebel Ali", "Al Qusais")
DEPOT_WEIGHTS: tuple[float, ...] = (0.37, 0.34, 0.29)  # share of drivers per depot

# (name, depot, capacity)
ROOMS: tuple[tuple[str, str, int], ...] = (
    ("Al Quoz Room A", "Al Quoz", 16),
    ("Al Quoz Room B", "Al Quoz", 12),
    ("Jebel Ali Training Room", "Jebel Ali", 14),
    ("Al Qusais Classroom", "Al Qusais", 12),
)

# ---- shifts and the slot grid -------------------------------------------------------------

SHIFTS: tuple[str, ...] = ("day", "night", "rotating")
SHIFT_WEIGHTS: tuple[float, ...] = (0.45, 0.30, 0.25)

# On-shift hours. Night runs past midnight.
DAY_SHIFT = (time(6, 0), time(14, 0))
NIGHT_SHIFT = (time(22, 0), time(6, 0))
# Rotating drivers work day shift in even ISO weeks and night shift in odd ISO weeks.

# Sunday to Thursday (Python weekday numbers: Mon=0 ... Sun=6).
WORK_WEEKDAYS: tuple[int, ...] = (6, 0, 1, 2, 3)
SLOT_HOURS: tuple[int, ...] = (9, 14, 18)
# Names for the three slots. Disruptions use them ("cancel the evening session").
SLOT_TIME_OF_DAY: dict[int, str] = {9: "morning", 14: "afternoon", 18: "evening"}


def time_of_day(hour: int) -> str:
    """morning before 12:00, afternoon before 17:00, evening after."""
    return "morning" if hour < 12 else "afternoon" if hour < 17 else "evening"
SATURDAY = 5
# A new or changed session or booking must start at least this long after sim now.
LEAD_TIME_HOURS = 48


def working_days(year: int) -> list[date]:
    """Every Sunday to Thursday date in the year."""
    d, end, out = date(year, 1, 1), date(year, 12, 31), []
    while d <= end:
        if d.weekday() in WORK_WEEKDAYS:
            out.append(d)
        d += timedelta(days=1)
    return out

# ---- people -------------------------------------------------------------------------------

DRIVER_COUNT = 300
INACTIVE_SHARE = 0.03
HIRE_YEARS = (2012, 2025)
TRAINER_COUNT = 12
TRAINER_MAX_SESSIONS_PER_WEEK = 5
TRAINER_COURSES_RANGE = (2, 4)
MIN_TRAINERS_PER_COURSE = 3

# Nationality mix and made-up name lists. Nationality is never sent to an LLM (rule 3).
NATIONALITIES: dict[str, dict] = {
    "Indian": {
        "weight": 0.30,
        "first": ["Ravi", "Arjun", "Suresh", "Vikram", "Anil", "Rahul", "Deepak", "Manoj", "Sanjay", "Ajay", "Kiran", "Prakash"],
        "last": ["Kumar", "Nair", "Menon", "Reddy", "Sharma", "Pillai", "Iyer", "Das", "Varma", "Joshi"],
    },
    "Pakistani": {
        "weight": 0.22,
        "first": ["Imran", "Bilal", "Usman", "Faisal", "Kamran", "Asif", "Tariq", "Nadeem", "Shahid", "Zubair"],
        "last": ["Khan", "Butt", "Qureshi", "Malik", "Chaudhry", "Abbasi", "Raza", "Siddiqui"],
    },
    "Filipino": {
        "weight": 0.14,
        "first": ["Jose", "Mark", "Paolo", "Rommel", "Jerome", "Christian", "Ramon", "Noel", "Arnel", "Rey"],
        "last": ["Santos", "Reyes", "Cruz", "Bautista", "Garcia", "Mendoza", "Villanueva", "Aquino"],
    },
    "Nepali": {
        "weight": 0.12,
        "first": ["Bikash", "Suman", "Ramesh", "Dipesh", "Kamal", "Prabin", "Santosh", "Bishal"],
        "last": ["Thapa", "Gurung", "Shrestha", "Rai", "Tamang", "Magar", "Karki"],
    },
    "Bangladeshi": {
        "weight": 0.10,
        "first": ["Rafiq", "Jahid", "Sohel", "Habib", "Mizan", "Rasel", "Shakil", "Arif"],
        "last": ["Hossain", "Rahman", "Islam", "Uddin", "Ahmed", "Mia", "Sarker"],
    },
    "Egyptian": {
        "weight": 0.07,
        "first": ["Ahmed", "Mostafa", "Karim", "Tamer", "Hany", "Sherif", "Amr", "Wael"],
        "last": ["Hassan", "Mahmoud", "Fathy", "Saleh", "Farouk", "Mansour", "Ibrahim"],
    },
    "Sri Lankan": {
        "weight": 0.05,
        "first": ["Nuwan", "Chaminda", "Kasun", "Lahiru", "Ruwan", "Saman"],
        "last": ["Perera", "Fernando", "Silva", "Jayasinghe", "Wickramasinghe", "Bandara"],
    },
}

# Words that would reveal nationality. Used to reject LLM text that leaks it.
NATIONALITY_WORDS: tuple[str, ...] = (
    "nationality", "nationalities",
    "indian", "india", "pakistani", "pakistan", "filipino", "filipina", "philippines", "philippine",
    "nepali", "nepalese", "nepal", "bangladeshi", "bangladesh", "egyptian", "egypt",
    "sri lankan", "sri lanka", "emirati",
)

TRAINER_NAMES: tuple[str, ...] = (
    "Ahmed Saleh", "Priya Menon", "John Mathew", "Fatima Noor", "Omar Haddad", "Grace Dsouza",
    "Hassan Ali", "Meera Pillai", "Daniel Joseph", "Layla Karim", "Samir Aziz", "Anita Rao",
    "Youssef Nabil", "Rachel Thomas",
)

# ---- courses ------------------------------------------------------------------------------


@dataclass(frozen=True)
class CourseDef:
    code: str
    name: str
    duration_hours: int
    default_capacity: int
    is_mandatory: bool
    yearly_target: int
    # Eligibility: None means every active driver.
    eligible_depots: tuple[str, ...] | None = None
    eligible_shifts: tuple[str, ...] | None = None


COURSES: tuple[CourseDef, ...] = (
    CourseDef("DD", "Defensive Driving", 4, 12, True, 240),
    CourseDef("FA", "First Aid", 4, 12, True, 260),
    CourseDef("FE", "Fuel Efficiency", 3, 12, False, 140, eligible_shifts=("night", "rotating")),
    CourseDef("EV", "EV Handling", 4, 10, False, 120, eligible_depots=("Al Quoz", "Al Qusais")),
    CourseDef("HZ", "Hazmat Awareness", 4, 10, True, 98, eligible_depots=("Jebel Ali",)),
    CourseDef("CS", "Customer Service", 3, 14, False, 200),
)

COURSE_BY_CODE: dict[str, CourseDef] = {c.code: c for c in COURSES}

# ---- show-up model ------------------------------------------------------------------------

SHOW_UP_BASE: dict[str, float] = {"day": 0.88, "rotating": 0.80, "night": 0.70}
SHIFT_CLASH_PENALTY = 0.25       # session overlaps the driver's on-shift hours that day
NIGHT_MORNING_PENALTY = 0.20     # night-shift driver (or rotating in a night week), session before 12:00
DRIVER_EFFECT_SD = 0.05          # per-driver random effect, fixed by the seed
WEEKLY_NOISE_SD = 0.03           # shared noise per ISO week
SHOW_UP_MIN, SHOW_UP_MAX = 0.02, 0.99
# Phase 10: a reminder adds this to the show-up probability of a treatment driver for that one session.
# A SIMULATION ASSUMPTION chosen for the course project, not a measured real-world effect.
REMINDER_EFFECT = 0.08

# ---- absences and disruptions (probabilities per simulated day) ---------------------------

ABSENCE_RATE_PER_DRIVER_DAY = 0.004
ABSENCE_DAYS_RANGE = (1, 5)
TRAINER_ABSENT_RATE = 0.03
TRAINER_ABSENT_DAYS_RANGE = (1, 5)
ROOM_CLOSED_RATE = 0.015
ROOM_CLOSED_DAYS_RANGE = (1, 3)
SESSION_CANCELLED_RATE = 0.02
DISRUPTION_LOOKAHEAD_DAYS = 14   # disruptions hit sessions in the next two weeks

# ---- booking policy -----------------------------------------------------------------------

SEED_BOOKING_DAYS = 21           # the seed books the first 3 weeks
WEEKLY_BOOKING_HORIZON_DAYS = 21 # each Saturday books the next 3 weeks

# Used when data/generated/absence_reasons.json does not exist yet.
FALLBACK_ABSENCE_REASONS: tuple[tuple[str, str], ...] = (
    ("Feeling unwell", "health"),
    ("Family emergency", "family"),
    ("Called in for an extra shift", "work"),
    ("Vehicle breakdown on the way", "transport"),
    ("Personal matter", "other"),
)

# ---- forecast and alerts (Phase 4) --------------------------------------------------------

EWMA_ALPHA = 0.3                 # weight of the latest week in the show-up and fill averages
SHRINK_PRIOR = 20                # the fleet rate counts as this many observations
DEFAULT_SHOW_UP = 0.75           # used only before any session has finished
DEFAULT_FILL = 0.80
Z90 = 1.645                      # 90% range from the normal approximation
P_HIT_LOW = 0.8                  # p_hit above this is low risk
P_HIT_HIGH = 0.5                 # p_hit below this is high risk
MIN_COMPLETED_SESSIONS = 3       # fewer completed sessions than this is insufficient_data
PACE_BAND = 0.05                 # within 5% of the target pace counts as on pace
LOW_SHOW_UP_MARGIN = 0.05        # show-up this far below the fleet rate is a reason
LOW_FILL = 0.70                  # fill rate below this is a reason
STALE_SHIFT = 0.10               # a locked alert is stale when the projection moves by 10% of the target
RESOLVE_WEEKS = 2                # weeks in a row at low or achieved before an alert auto-resolves
REPLAN_AFTER_DAYS = 14           # an approved alert still at risk this long after approval may be re-planned
REPLAN_MIN_PHIT_GAIN = 0.15      # ...unless p_hit has risen at least this much since approval
REPLAN_COOLDOWN_DAYS = 28        # at most one re-planned alert per course in this many days

# ---- constraint checker (Phase 5) ---------------------------------------------------------

MAX_PLAN_ACTIONS = 60            # a plan has at most this many actions
MAX_NEW_SESSIONS = 4             # add_session temp refs run "new:1" to "new:4"
NEW_SESSION_MIN_DRIVERS = 4      # a new session needs this many drivers booked by the same plan
MIN_REST_HOURS = 12              # from the end of one session to the start of the next, same driver
MAX_SESSIONS_PER_DAY = 1         # per driver


# ---- Phase 10: driver reminders -------------------------------------------------------------

REMINDER_THRESHOLD = 0.75        # remind bookings whose predicted show-up is below this
REMINDER_HORIZON_DAYS = 7        # bookings starting within this many days after Saturday's end
REMINDER_BATCH_SIZE = 10         # drivers per LLM call
REMINDER_MAX_WORDS = 60
