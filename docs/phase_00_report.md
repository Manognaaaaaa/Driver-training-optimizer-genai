# Phase 0 report: Foundation

Status: done.

Phase 0 sets up an empty but working full-stack skeleton with the complete database schema. Later phases only add logic.

## What was built

### Backend (`backend/`)

| Part | File | Notes |
|---|---|---|
| Settings | `app/config.py` | `Settings` class (pydantic-settings) with all 29 variables from `.env.example`, with defaults. Reads `backend/.env` from any working directory. |
| Database | `app/database.py` | `engine`, `SessionLocal`, `Base`, `get_db`, `get_engine`. SQLite has foreign keys on. A relative SQLite path is resolved to `backend/`. |
| Models | `app/models/` | 22 tables as typed SQLAlchemy 2.0 models (see below). |
| App | `app/main.py` | Creates all tables on startup. CORS for `http://localhost:5173`. Routers are listed in `ROUTERS` and mounted under `/api`. |
| Health | `app/routers/health.py` | `GET /api/health` returns `{"status":"ok","database":"ok","tables":22}`, or status 503 with `{"detail","code"}` if the database cannot be reached. |
| Tests | `tests/` | In-memory SQLite fixture and TestClient fixture. 9 tests. |
| Packages | `requirements.txt` | Pinned versions, all installed and tested on Python 3.12.10 on Windows. |

Empty packages are in place for later phases: `schemas/`, `services/`, `solver/`, `llm/`, `simulator/`, `live/`.

### Tables (22)

| Group | File | Tables |
|---|---|---|
| Master data | `models/master.py` | depots, drivers, trainers, trainer_courses, rooms, courses, training_targets |
| Scheduling | `models/scheduling.py` | sessions, enrollments, driver_absences, sim_state |
| Planning | `models/planning.py` | alerts, forecast_snapshots, disruption_events, planner_runs, strategy_specs, plans, reminders, calendar_outbox |
| LLM | `models/llm.py` | llm_calls, llm_cache |
| Audit | `models/audit.py` | audit_log |

Schema details:

- Every foreign key column has an index. There are also `ix_sessions_start`, `ix_enrollments_driver_id` and `ix_alerts_status`.
- Unique constraints: `drivers.employee_code`, `rooms.name`, `courses.code`, `depots.name`, `training_targets(course_id, year)`, `enrollments(driver_id, session_id)`.
- Status and type fields have CHECK constraints that list the allowed values. Risk levels use the Phase 4 set: achieved, low, medium, high, insufficient_data.
- `sim_state` can only hold one row (`id = 1`).
- The `sessions` table maps to the class `TrainingSession`, so it does not clash with SQLAlchemy's `Session`.
- `created_at` and `updated_at` use real time. Everything else that needs "now" will use the simulated clock (CLAUDE.md rule 6).

### Frontend (`frontend/`)

- Vite, React 18, TypeScript, Tailwind CSS v4, React Router, TanStack Query. Recharts and FullCalendar (daygrid and timegrid) are installed for later phases.
- `src/lib/api.ts`: a fetch wrapper. The base URL comes from `VITE_API_URL` (default `http://localhost:8000`). Errors are thrown as `ApiError` with `detail` and `code`.
- Layout: a left sidebar with 11 routes, and a top bar with the app name, a simulated date placeholder and an API status dot.
- The status dot polls `/api/health` every 5 seconds. It is green when the call succeeds and red otherwise.
- `src/components/ui/`: Button, Card, Badge, Table, EmptyState, LoadingState, ErrorState. They use a grey palette with indigo as the one accent colour, `rounded-lg` and `text-sm`.
- Every page is a placeholder that says which phase builds it. There is also a "Page not found" route.

## Checks

| Check | Result |
|---|---|
| `pytest -q` | 9 passed |
| `uvicorn app.main:app`, then `GET /api/health` | `{"status":"ok","database":"ok","tables":22}` |
| `backend/training.db` | Created on startup and ignored by git |
| `npm run build` | Passes with no type errors |
| `npm run dev`, all 11 routes | Each loads its page, and the sidebar link is highlighted. No console errors. |
| API dot | Green with the backend running. Red within one poll after the backend stops. |

## How to run

Backend:

```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload        # http://localhost:8000/docs
pytest -q
```

Frontend:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev                          # http://localhost:5173
npm run build
```

## Notes for later phases

- On this machine `python` runs Python 3.14, so the venv must be created with `py -3.12`. CLAUDE.md and the README now say this.
- pytest shows one deprecation warning from Starlette's TestClient about `httpx`. It comes from the installed packages, not from our code, and does not affect the tests.
- Vitest is listed in CLAUDE.md but is not set up yet. It will be added in the first phase that has frontend logic to test.
- There are no Alembic migrations. After a schema change, delete `backend/training.db` and restart the backend.
