# Phase 11 report: Google Calendar sync and live updates

Status: done. The live Google Calendar was not tested on this machine (there is no service account here). Everything else was checked end to end in dry-run mode, and the Google path was tested with a fake client.

## What was built

| File | What it does |
|---|---|
| `app/services/calendar_outbox.py` | `enqueue` / `enqueue_if_synced`: which session changes are queued, and how pending rows merge |
| `app/services/calendar_sync.py` | Google client (service account), fixed event id per session, `process_outbox` with retries, dry run, `outbox_view` |
| `app/models/planning.py` | New nullable outbox columns: `note`, `payload`, `processed_at` |
| `app/routers/calendar.py` | `GET /api/calendar/outbox`, `POST /api/calendar/sync` |
| `app/routers/alerts.py`, `routers/sim.py` | Run the sync as a background task after an approval and after every sim advance |
| `scripts/calendar_push.py` | Demo: queue and send the next N days of sessions |
| `app/live/bus.py` | In-process event bus; `publish_after_commit`; SQLAlchemy after-commit and after-rollback hooks |
| `app/routers/live.py` | `GET /api/live/stream` (Server-Sent Events) |
| Services that publish | `simulator/engine.py`, `routers/sim.py` (reset), `services/alerts.py`, `services/decisions.py`, `services/planner_runs.py`, `llm/strategist.py`, `services/disruption_apply.py`, `services/reminders.py`, `services/calendar_sync.py` |
| `frontend/src/lib/live.ts`, `hooks/useLiveUpdates.ts` | Event → query keys, toasts, connection status, one EventSource per tab |
| `frontend/src/components/Layout.tsx` | "Live" indicator in the top bar |
| `frontend/src/lib/planner.ts` | Planner polling only while the live stream is down |
| `frontend/src/pages/SimulationPage.tsx`, `lib/calendarSync.ts` | Play / Pause with speed, and the Google Calendar card |

## Calendar sync

### What is queued
Only sessions created or changed by an **approved plan** or a **manual edit** (create, update, cancel) are queued, never the seeded year.
- **Bookings:** a manual booking or cancellation queues an update only when the session is already on the calendar.
- **Disruptions:** a cancellation removes the event of a synced session.
- **Merging:** a pending row for the same session is merged:
  - create + update → create
  - create + delete → nothing (the event was never sent)
  - update + delete → delete

### The event
- **Title:** "<Course> with <Trainer>"
- **Location:** "<Room>, <Depot> depot"
- **Time:** start and end in `Asia/Dubai`
- **Description:** "Booked: N of C drivers", then "Created by Training Optimiser"

### Never a second event
Each session has a fixed event id: `to<session id>c<hash of the calendar id>`, using the characters Google allows.
- A create for a session that already has an event becomes an update.
- If Google answers "already exists" (409) on insert, that event is patched instead, which also brings back one deleted earlier.
- So retries, a crash between the Google call and our commit, or running the demo script twice all give one event per session.

### Retries
- Up to 5 tries per row, waiting 1, 2, 4 and 8 seconds between them, then the row is marked `failed` with the last error.
- Errors that won't fix themselves (403 calendar not shared, 400 bad request) fail at once. 404/410 on a delete count as done.
- The sync runs under a process lock and commits after each row.

### Dry run
When `CALENDAR_SYNC_ENABLED=false`, `GOOGLE_CALENDAR_ID` is empty, or the service account file is missing:
- rows are marked `done` with note `dry_run`
- the event that would have been sent is stored in `payload` and logged (logger `calendar_sync`)
- Google is never called

The Simulation page shows the mode and why. Tests force dry run in `conftest.py` whatever `.env` says, so a test can never reach Google (rule 7).

### When it runs
- after every approval and every sim advance (a background task, after the commit)
- `POST /api/calendar/sync` on demand
- `python -m scripts.calendar_push --days 14` for a demo

Every run that sends anything writes a `calendar_synced` audit row (rule 9).

### Setting up the sandbox calendar
1. In Google Cloud, create a project, enable the **Google Calendar API**, create a **service account**, and download its JSON key to `backend/credentials/service_account.json` (git-ignored; never commit it).
2. In Google Calendar, create a calendar (for example "Training Optimiser sandbox"). Under *Share with specific people*, add the service account's email (`...@...iam.gserviceaccount.com`) with **Make changes to events**.
3. Copy the calendar's **Calendar ID** (Settings → Integrate calendar).
4. In `backend/.env`:
   ```
   CALENDAR_SYNC_ENABLED=true
   GOOGLE_SERVICE_ACCOUNT_FILE=credentials/service_account.json
   GOOGLE_CALENDAR_ID=<the calendar id>
   ```
5. Restart the backend. The Simulation page should say **Live** on the Google Calendar card.

## Live updates

### Publishing
- **Only after commit:** code calls `publish_after_commit(db, type, **data)`. The event is parked on the session, sent by a SQLAlchemy `after_commit` hook, and dropped on rollback. A browser that refetches on an event therefore always sees that event's data.
- **Thread-safe:** publishing works from request threads, the planner's background thread and the calendar sync.

### Stream
- **`GET /api/live/stream`:** sends `hello` on connect and a keep-alive every 15 seconds. The browser reconnects after 3 seconds.

### Events

| Event | Sent when | Browser refreshes | Toast |
|---|---|---|---|
| `sim_advanced` | advance, reset | everything | |
| `alert_changed` | alert opened, updated, resolved or stale; planning started or finished; approved; rejected | alerts, tracking | opened, resolved, plans ready |
| `planner_progress` | each planner stage | that run (plus alerts when it finishes) | |
| `plan_approved` | approval | everything | yes |
| `disruption_applied` | typed or simulated disruption | disruptions, sessions, calendar, alerts | |
| `reminders_created` | weekly reminder run | reminders | |
| `calendar_synced` | outbox run | calendar card, audit log | |

### Frontend
- **One `EventSource` per tab** (`useLiveUpdates` in `Layout`).
- **Live dot:** shows the connection. After a reconnect every query refreshes once, in case events were missed.
- **Planner panel:** no longer polls every 2 seconds. It updates from `planner_progress` and polls only while the stream is down.

### Autoplay
**Play** advances one day every 1, 3 or 5 seconds. The next step waits for the last one to finish. Autoplay stops by itself:
- on an error (for example while plans are being made)
- on 31 December
- when you leave the page

### Limits
- **One server process:** the bus is in-process, so it assumes uvicorn runs with a single worker, which is how this app runs. More workers would need Redis or Postgres `LISTEN/NOTIFY`.
- **Shutdown:** open streams keep a connection alive. Run uvicorn with `--timeout-graceful-shutdown 3` so Ctrl+C and `--reload` don't wait on them.

## Checks
- **Tests:** backend 414 passed; frontend 45 passed; the build succeeds.
  - `test_calendar_outbox.py`: merge rules; seeding and sim advances queue nothing; manual create then cancel.
  - `test_calendar_sync.py` (fake Google client):
    - idempotent create
    - 409 patched instead of duplicated
    - retry then success
    - 5 tries then failed with the error
    - a client error fails at once
    - delete
    - dry run
    - the outbox API
  - `test_live_bus.py`:
    - nothing is sent before commit, and a rollback sends nothing
    - cross-thread delivery
    - the SSE stream sends `hello` and then the event
    - reset and advance publish the right events
  - `test_phase9_e2e.py`: approval publishes `plan_approved` and `alert_changed`, and the calendar sync runs after the commit as dry-run rows.
  - `src/lib/live.test.ts`, `src/lib/calendarSync.test.ts`.
- **In the browser** (seed 42, from 26 Mar):
  - **Two tabs:** Simulation in one, Dashboard in the other. Play at one day per second moved the Dashboard's date from 26 Mar to 31 Mar, then 4 Apr, with no reload, and the Live dot stayed green.
  - **Approval:** a planner run on First Aid and approval of the top plan (4 new sessions, 48 bookings). The Dashboard tab showed "First Aid: a plan was approved and the schedule updated", and the Google Calendar card listed 4 dry-run "Add event" rows.
- **Demo script:** `python -m scripts.calendar_push --days 7` queued and dry-ran 5 sessions.

## How to check it (PowerShell)

```powershell
cd backend
.venv\Scripts\Activate.ps1
pytest -q
uvicorn app.main:app --timeout-graceful-shutdown 3
python -m scripts.calendar_push --days 14
# open http://localhost:5173 in two tabs: Simulation in one (press Play), Dashboard in the other
```
