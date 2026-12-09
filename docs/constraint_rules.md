# Constraint rules

The constraint checker (`backend/app/services/constraints.py`) is the final judge of every plan. It is deterministic and read-only. It never writes to the database. For each problem it returns a violation with:
- a code
- a category
- a message written for a trainer
- the index of the action that caused it
- the entity it is about (driver, session, trainer, room, course or plan)

All the numbers live in `backend/app/simulator/rules.py`.

## How a check runs

1. **Parse.** The raw plan is checked against the Plan schema (`app/schemas/plan.py`). Schema errors come back as violations, not exceptions.
2. **Load.** One batch read covers every driver, session, trainer, room, booking and absence the plan touches. The rule functions never query the database.
3. **Apply in order.** Each action is checked against the state just before it.
   - A seat that a `move_driver` freed earlier in the plan is free for a later `enroll_driver`.
   - A temp ref like `new:1` exists only after its `add_session`.
4. **Reported but still applied.** An action with a hallucination or `BAD_TEMP_REF` violation is not applied, because there is nothing real to apply. Any other kind of violation is reported and the action is still applied. That way, later capacity and clash counts reflect the plan as written. A repeated action (`DUPLICATE_ACTION`) is reported and skipped.
5. **Plan-level rules.** These run last: an empty plan, too many new sessions, and new sessions with too few drivers.

A plan is valid only when it has no violations at all.

### Rules that hide others
- If the driver or the session is unknown, the action gets only `UNKNOWN_DRIVER` or `UNKNOWN_SESSION`. None of the other booking rules run.
- Two sessions for the same driver are reported under exactly one of these codes:
  1. `DRIVER_DOUBLE_BOOKED` if they overlap
  2. otherwise `MAX_SESSIONS_PER_DAY` if they are on the same day
  3. otherwise `MIN_REST_GAP`
- For a move, a course mismatch between the from and to sessions is reported once, as `WRONG_COURSE`.

## Codes

The examples use the hand-built test world in `tests/test_constraints.py`. In that world, now is Sun 1 Mar 2026, 08:00.

### Hallucination: ids that do not exist

| Code | Rule | Example |
|---|---|---|
| `UNKNOWN_DRIVER` | `driver_id` is not a driver in the database. | Enroll driver 9999. |
| `UNKNOWN_SESSION` | The session id is not in the database, or the temp ref is not created anywhere in the plan. | Enroll into session 9999, or into `new:3` with no `add_session new:3`. |
| `UNKNOWN_TRAINER` | The `add_session` trainer does not exist. | `trainer_id: 9999`. |
| `UNKNOWN_ROOM` | The `add_session` room does not exist. | `room_id: 9999`. |
| `UNKNOWN_COURSE` | The plan's `course_id`, or an `add_session` course, does not exist. | `course_id: 9999`. |

### Availability: the driver cannot take this seat

| Code | Rule | Example |
|---|---|---|
| `INACTIVE_DRIVER` | The driver is not active. | Enroll an inactive driver. |
| `DRIVER_NOT_ELIGIBLE` | The course does not allow the driver's depot or shift (`rules.COURSES`). For example, Fuel Efficiency is for night and rotating drivers only. | A day-shift driver into Fuel Efficiency. |
| `DRIVER_ABSENT` | The session date is inside one of the driver's absences. | A driver absent 8 to 10 Mar, booked on Sun 8 Mar. |
| `ALREADY_COMPLETED` | The driver already has an attended booking for this course this year. | A driver who completed Defensive Driving in February. |
| `ALREADY_BOOKED_COURSE` | The driver has another booked seat in this course, or this same session. A move frees its old seat first, so a move does not trigger this. | A driver booked on Sun 8 Mar, enrolled again on Tue 10 Mar. |
| `DRIVER_DOUBLE_BOOKED` | The session overlaps in time with another session the driver is booked on. | Booked 14:00 to 18:00, enrolled 15:00 to 18:00 the same day. |
| `MOVE_NOT_BOOKED` | `move_driver` names a from-session the driver is not booked on. | Move a driver out of a session they never joined. |

### Shift

| Code | Rule | Example |
|---|---|---|
| `DRIVER_ON_SHIFT` | The session overlaps the driver's working hours that day. Day shift is 06:00 to 14:00. Night shift is 22:00 to 06:00. A rotating driver works days in even ISO weeks and nights in odd ones. | A day-shift driver on a 09:00 session. |
| `NIGHT_SHIFT_MORNING` | The driver works nights that day (a night driver, or a rotating driver in a night week), and the session starts before 12:00. | A night driver on Sun 8 Mar, 09:00. |

### Rest

| Code | Rule | Example |
|---|---|---|
| `MAX_SESSIONS_PER_DAY` | The driver already has `MAX_SESSIONS_PER_DAY` (1) other sessions that day that don't overlap this one. | Booked at 14:00, enrolled at 18:00 the same day. |
| `MIN_REST_GAP` | Less than `MIN_REST_HOURS` (12) between the end of one of the driver's sessions and the start of the next, on different days. | Ends Sun 22:00, next starts Mon 09:00, which is 11 hours. |

### Capacity

| Code | Rule | Example |
|---|---|---|
| `OVER_CAPACITY` | The session is already full when this booking is applied. It is reported at the action that first goes over. | Enroll into a 2-seat session that has 2 bookings. |
| `NEW_SESSION_TOO_SMALL` | After all actions, a new session has fewer than `NEW_SESSION_MIN_DRIVERS` (4) drivers booked into it by the same plan. | Add `new:1` and enroll 3 drivers. |

### Trainer (for `add_session`)

| Code | Rule | Example |
|---|---|---|
| `TRAINER_INACTIVE` | The trainer is not active. | An inactive trainer. |
| `TRAINER_NOT_QUALIFIED` | The course is not in the trainer's `trainer_courses`. | A trainer qualified only for Defensive Driving, on Fuel Efficiency. |
| `TRAINER_DOUBLE_BOOKED` | The trainer already has a scheduled session, real or new in this plan, that overlaps. | A new session at the same time as one the trainer teaches. |
| `TRAINER_UNAVAILABLE` | A `resource_blocks` row (Phase 8 disruptions) says the trainer is away on that date, for the whole day or for that part of the day (morning before 12:00, afternoon before 17:00, evening after). | Trainer One is away on the morning of Wed 11 Mar. |
| `TRAINER_WEEKLY_LOAD` | The trainer already has `max_sessions_per_week` sessions that are not cancelled in that ISO week (Monday to Sunday). This is the same count `sessions.validate_session` uses. | A trainer with a limit of 2 who already has 2 that week. |

### Room (for `add_session`)

| Code | Rule | Example |
|---|---|---|
| `ROOM_DOUBLE_BOOKED` | The room already has a scheduled session, real or new, that overlaps. | Big Room is in use on Tue 10 Mar, 14:00. |
| `ROOM_CLOSED` | A `resource_blocks` row says the room is closed on that date (whole day or that part of the day). | Small Room is closed on Thu 12 Mar. |
| `ROOM_CAPACITY` | The session capacity is bigger than the room's capacity. | Capacity 12 in an 8-seat room. |

### Schedule

| Code | Rule | Example |
|---|---|---|
| `SESSION_NOT_SCHEDULED` | The target session is cancelled or completed. | Enroll into a cancelled session. |
| `SESSION_IN_PAST` | The session, real or new, starts at or before now. For a move, it is also checked on the from-session. | Enroll into a February session. |
| `LEAD_TIME` | The session starts in the future but less than `LEAD_TIME_HOURS` (48) after now. A changed booking counts too, so it is also checked on a move's from-session. | Enroll into a session on Mon 2 Mar, 14:00, which is 30 hours away. |
| `WRONG_COURSE` | The session, real or new, is not for the plan's course. A move must also stay within one course. | A Defensive Driving plan enrolling into Fuel Efficiency. |
| `OFF_GRID_SLOT` | The new session is not Sunday to Thursday, or does not start at exactly 09:00, 14:00 or 18:00. | A 10:00 start. |
| `BAD_DURATION` | End minus start is not the course's `duration_hours`. | A 3-hour Defensive Driving session (the course is 4 hours). |

### Schema and plan level

| Code | Rule | Example |
|---|---|---|
| `BAD_TEMP_REF` | The temp ref is not `new:1` to `new:4`, is created twice, or is used before its `add_session`. | `temp_ref: "session-x"`, or enroll into `new:1` before adding it. |
| `TOO_MANY_ACTIONS` | More than `MAX_PLAN_ACTIONS` (60) actions, or more than `MAX_NEW_SESSIONS` (4) `add_session` actions. | Five `add_session` actions. |
| `DUPLICATE_ACTION` | An action identical to an earlier one. It is reported and skipped. | The same enroll twice. |
| `EMPTY_PLAN` | The plan has no actions. | `"actions": []`. |
| `SCHEMA_ERROR` | Any other schema problem: a missing field, a wrong type or an unknown action type. The message names the field. | `"course_id": "not a number"`. |

## For the solver (Phase 6)

These helpers call the same rule lists as `check_plan`, so the solver can never offer something the checker refuses:
- `load_context(db, now, driver_ids, session_ids, trainer_ids, room_ids, weeks)` builds the snapshot.
- `driver_can_book(snap, driver_id, session_ref, plan_course_id)`
- `trainer_can_run(snap, trainer_id, Slot(course_id, start, end))` checks the slot rules and the trainer rules.
- `room_can_host(snap, room_id, slot, capacity)`

A test checks that `driver_can_book` and `check_plan` give the same codes on 200 random driver and session pairs from the seeded year.

## API

`POST /api/constraints/check` takes the raw plan JSON and returns `{is_valid, violations, summary}`. It is a dry run at sim now. It writes nothing, not even an audit row. A schema problem also comes back as 200 with `SCHEMA_ERROR` violations, so the caller always gets the same shape.
