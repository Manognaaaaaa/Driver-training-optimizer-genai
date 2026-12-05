# Phase 3 report: ERP pages (CRUD and calendar)

Status: done.

Phase 3 adds the admin side of the app. A trainer can view, create, edit, deactivate and delete drivers, trainers, rooms, courses and sessions, book drivers onto sessions, and see every session on a calendar coloured by how full it is.

## Design note

### Backend

Routers stay thin. All validation lives in services (`app/services/`), and every service takes a `Session` and plain arguments.

| File | What it holds |
|---|---|
| `services/errors.py` | `DomainError(status, code, detail)`. A handler in `main.py` returns it as `{"detail", "code"}`. |
| `services/audit.py` | `record(...)`, which writes one `audit_log` row with actor `trainer` and the sim time. `changes(obj, data)` applies a patch and returns `{field: [old, new]}`. |
| `services/pagination.py` | `Page[T]` (`items, total, limit, offset`) and `paginate()`, with a whitelist of sortable columns |
| `services/drivers.py`, `trainers.py`, `rooms_courses.py` | Master data. This includes absences, a trainer's courses and this year's target for each course. |
| `services/sessions.py` | Sessions, `validate_session()`, and the calendar feed |
| `services/enrollments.py` | Manual bookings and cancellations |

**Session rules (decided before coding).** Creating or moving a session checks every new-session rule in CLAUDE.md. Each rule returns a 409 with its own code:

| Code | Rule |
|---|---|
| `off_grid_slot` | Sunday to Thursday, starting at 09:00, 14:00 or 18:00 |
| `lead_time` | Starts at least 48 hours after sim now (`rules.LEAD_TIME_HOURS`) |
| `trainer_inactive`, `trainer_not_qualified` | The trainer is active and qualified for the course |
| `trainer_busy`, `room_busy` | No overlap with another scheduled session |
| `trainer_weekly_limit` | No more than the trainer's sessions per ISO week, the same week the seed uses |
| `room_too_small` | Seats are no more than the room's capacity |

When an edit changes only the seat count, the slot, trainer and lead-time checks don't run again. The seat count can't go below the number of drivers already booked (`capacity_below_bookings`). Past, completed or cancelled sessions are locked (`session_locked`). Deleting a session cancels it and its bookings. Sessions are never hard-deleted.

**Booking rules (decided before coding).** Basic checks only. Each has its own 409 code:
- `session_not_bookable`: the session is scheduled and has not started
- `session_full`: there is a free seat
- `driver_inactive`: the driver is active
- `already_booked`: not already booked on this session or on another session of the same course
- `already_completed`: not already completed this course this year
- `driver_absent`: not absent that day
- `driver_busy_that_day`: at most one session a day

The shift rules and the 12-hour gap are left to the Phase 5 checker. Re-booking a cancelled booking reuses its row, because there is one row per driver and session.

**Delete or deactivate.** A driver with upcoming bookings, or a trainer with upcoming sessions, can't be deleted (409 `has_future_bookings`). A driver or trainer with any past history gets 409 `has_history`. In both cases the UI suggests deactivating instead. Rooms and courses that have sessions return 409 `in_use`.

**Audit.** Every create, update and delete through the API writes one `audit_log` row with actor `trainer`. Updates store the changed fields as `[old, new]`. Reads write nothing, and a test checks this.

### API

| Route | Notes |
|---|---|
| `GET/POST /api/drivers`, `GET/PATCH/DELETE /api/drivers/{id}` | Filters: `search` (name or employee code), `depot_id`, `shift`, `active`. `GET {id}` adds upcoming bookings, completed courses, absences and a matching note. |
| `GET/POST /api/drivers/{id}/absences`, `DELETE .../{absence_id}` | |
| `/api/trainers` | `course_ids` on read and write. Filters: `course_id` and `active`. `GET {id}` adds upcoming sessions. |
| `/api/rooms`, `/api/courses` | A course includes `target` for the sim year, and the target is editable |
| `GET/POST /api/sessions`, `GET/PATCH/DELETE /api/sessions/{id}` | Filters: course, trainer, room, `start`/`end` and status. `GET {id}` adds the roster. |
| `GET/POST /api/enrollments`, `PATCH /api/enrollments/{id}` | Filters: session, driver and status. `PATCH` only cancels. |
| `GET /api/calendar?start&end&course_id&depot_id` | Sessions overlapping the range, with `booked`, `capacity` and `fill_rate`. Booked counts booked, attended and missed. The range is at most 62 days. |
| `GET /api/depots` | Lookup for filters |

Every list takes `limit` (1 to 200), `offset`, `sort` and `order`. An unknown sort column returns 422 `bad_sort`.

**Driver notes.** The driver drawer shows the note from `driver_notes.json` with the same shift and depot and the closest years of service. The UI labels it as a sample note written by AI for that profile, because it was generated for a profile, not for that person.

### Frontend

- `lib/resources.ts` has the types, the query keys and the hooks: `useList`, `useDetail`, `useAll`, `useSave`, `useRemove` and `useAction`.
  - Keys are `[resource, 'list', params]`, `[resource, 'detail', id]` and `['calendar', params]`.
  - A mutation refreshes its own resource plus the related ones. A booking, for example, refreshes sessions, the calendar, drivers and sim progress. Later phases can do the same with `invalidateQueries({ queryKey: [resource] })`.
- New UI pieces: `Drawer`, `Modal`, `ConfirmDialog`, a `Toast` provider, `Tabs`, `Pagination`, `SortHeader`, `FillBar`, and form controls.
- **Master data** has five tabs. Each tab has search, filters, sortable columns, pagination, a detail drawer, a create and edit modal, confirm dialogs, and toasts that show the server's message on a 409.
  - The driver drawer shows the profile, the matched note, upcoming bookings, completed courses, and absences (with add and remove).
  - The session drawer shows the details, a fill bar, the roster with booking status, cancel buttons, and a "Book a driver" search.
  - The session form lists only active trainers qualified for the chosen course, and offers only the three start times.
- **Calendar** uses FullCalendar's week and month views, opening on the sim date with a sim "now" line. It has course and depot filters and a colour key: amber under half full, indigo half full or more, green full, grey cancelled. Clicking a session opens the same session drawer.
- `lib/fill.ts` (`fillLevel`) and the new helpers in `lib/format.ts` have Vitest tests.

The `/courses` page is still a placeholder. Phase 4 turns it into the course progress and forecast page. Course records are edited in the Master data Courses tab.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 115 passed (27 new) |
| `npm run test` | 8 passed (fill colour helper and date formatting) |
| `npm run build` | Passes |
| Browser, dev DB on seed 42 | All the steps below worked as expected |

Steps checked in the browser:
- Created driver D9001, found them by search, and deactivated them with a confirmation.
- A Friday session was refused with the slot grid message as a toast.
- Created a Sunday 18:00 session, and it showed on the calendar in amber at 0/12.
- Lowered the session to 1 seat. Booking one driver was refused with "already booked on another Defensive Driving session" (correct). Booking another driver turned the event green at 1/1.
- Month view and the filters worked.
- Five `trainer` audit rows were written for these steps.

## Notes for later phases

- Phase 4: the `/courses` page is free for the forecast view. Use `['courses']` and `['sim']` query keys.
- Phase 5: `validate_session()` covers the new-session rules. The booking checks in `enrollments.book()` are a subset of the booking rules. The checker should own the full list and reuse these codes where they match.
- Phase 9 and 11: approving a plan should invalidate `sessions`, `enrollments`, `calendar` and `drivers`.
- The 409 codes listed above are stable. The UI shows the `detail` text as it is, so keep it in plain English.
