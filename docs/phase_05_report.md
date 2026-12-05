# Phase 5 report: constraint checker

Status: done.

Phase 5 adds the checker that judges every plan before it is stored and again before it is applied (CLAUDE.md rule 4). It is deterministic and read-only. For each problem it gives a code, a category and a plain-English reason. It was built before the solver and the LLM, and both will use it.

## What was built

| File | What it does |
|---|---|
| `app/schemas/plan.py` | The Plan schema, with three actions: `enroll_driver`, `move_driver` and `add_session`, at most 60 actions. It also holds `Violation`, `CheckResult`, every code with its category, and `parse_plan`. |
| `app/services/constraints.py` | The checker. It covers the snapshot loader, applying actions in order, the rule lists, `check_plan`, and the solver helpers `driver_can_book`, `trainer_can_run` and `room_can_host`. |
| `app/routers/constraints.py` | `POST /api/constraints/check`, a dry run |
| `docs/constraint_rules.md` | Every code, with its category, the exact rule and an example |
| `simulator/rules.py` | New constants: `MAX_PLAN_ACTIONS`, `MAX_NEW_SESSIONS`, `NEW_SESSION_MIN_DRIVERS`, `MIN_REST_HOURS` and `MAX_SESSIONS_PER_DAY` |

## Design

- **One read, then pure functions.** `load_snapshot` runs a fixed set of batch queries:
  - courses
  - drivers and their depots
  - absences
  - this year's bookings with their sessions
  - the sessions the plan names
  - trainer and room sessions in the ISO weeks of any new sessions
  - booked seats
  - trainers and their courses
  - rooms

  After that, every rule is a small function `(snapshot, context) -> list[Violation]`, and none of them query.
- **Order matters.** Actions are applied in order on the snapshot. A move frees its old seat before it books the new one. A temp ref exists only after its `add_session`.
- **Reported but still applied.** Hallucinated ids and bad temp refs are not applied. Other violations are reported and the action still counts, so a later capacity check sees the plan as written.
- **One code per problem.** An unknown driver or session hides the other booking rules. Two sessions for the same driver are reported as an overlap, the same day, or too little rest, never more than one of these.
- **Reuse.**
  - The shift and eligibility logic comes from the simulator (`engine.shift_on`, `clashes_with_shift`, `is_absent` and `is_eligible`), so the checker and the simulator can't disagree.
  - The weekly trainer load uses the same ISO week as `sessions.validate_session`.
- **Shared with the solver.** `driver_can_book`, `trainer_can_run` and `room_can_host` call the same rule lists as `check_plan`. A test compares `driver_can_book` with `check_plan` on 200 random driver and session pairs from seed 42 after 30 days. The violation codes match for every pair, and the sample contains both valid and invalid pairs.
- **No IDs for the LLM.** Violations carry ids for the UI and the solver. Phase 7 should give the strategist counts by code only (rule 2).

### Additions you approved
- `DRIVER_NOT_ELIGIBLE`: the course eligibility rules in `rules.COURSES`.
- `TRAINER_INACTIVE`: matches the Phase 3 session form.
- `UNKNOWN_COURSE`.
- `SCHEMA_ERROR`: any other schema problem, with the field named in the message.

### Choices worth knowing
- **Lead time on moves.** A move's from-session must also be at least 48 hours away, because CLAUDE.md says a changed booking needs 48 hours too.
- **More than 4 new sessions** is reported as `TOO_MANY_ACTIONS`, and also as `BAD_TEMP_REF` for `new:5`.
- **The dry-run endpoint always returns 200** with a `CheckResult`, even for a malformed plan, so callers handle one shape.
- **Existing bookings are not re-checked.** The checker only judges the plan's actions. The legacy weekly booking run ignores the two shift rules on purpose (see `rules.py`), so the existing schedule still contains bookings that a plan could never make. Phase 6 can move those drivers.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 247 passed (89 new) |
| Every code has a failing and a passing test | The meta-test `test_every_code_has_a_case` passes (35 codes, 70 cases) |
| Order: a move frees a seat that a later enroll uses | Valid. Reversed, the result is `OVER_CAPACITY` |
| Temp refs | Enrolling into `new:1` after its `add_session` is valid. Before it, the result is `BAD_TEMP_REF`. An undefined `new:3` gives `UNKNOWN_SESSION` |
| Read-only | Every table has the same row count, and the session has nothing new, dirty or deleted |
| Live dry run on the dev database (Thu 21 May) | A hand-written bad plan returned the 8 violations below. The row count was 1939 before and 1939 after |

The live dry run used this plan:
1. enroll an unknown driver
2. add a session at 10:00 in a busy room
3. enroll a night driver into a 09:00 session that is full

It returned:
- `UNKNOWN_DRIVER`: "There is no driver with id 99999."
- `OFF_GRID_SLOT`: "Sessions run Sunday to Thursday at 09:00, 14:00, 18:00. Sun 24 May, 10:00 is not one of those slots."
- `BAD_DURATION`, `TRAINER_DOUBLE_BOOKED` and `ROOM_DOUBLE_BOOKED` for the new session
- `OVER_CAPACITY`: "Defensive Driving on Sun 24 May, 09:00 is full (12 seats)."
- `NIGHT_SHIFT_MORNING`: "Jose Aquino (D0001) works nights that week and Defensive Driving on Sun 24 May, 09:00 starts before 12:00."
- `NEW_SESSION_TOO_SMALL`: "new session new:1 ... has 0 drivers booked by this plan, fewer than 4."

## Notes for later phases

- **Phase 6 (solver).** Build the snapshot once with `load_context`, then filter candidate (driver, session) pairs with `driver_can_book`, and candidate slots with `trainer_can_run` and `room_can_host`. Each plan the solver produces still goes through `check_plan`.
- **Phase 7 (strategist).** Feed back `summary` and counts by code, not messages, because messages contain names.
- **Phase 9 (approve).** Call `check_plan` again right before applying.
- **Commits.** The plan listed separate commits for the booking rules and the session rules. They went into one commit with the checker, because the rule lists and their tests share one file.
