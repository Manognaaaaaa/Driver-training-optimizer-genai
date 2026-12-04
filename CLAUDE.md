# CLAUDE.md: Training Optimiser v2

Read this file fully before every task. It is the single source of truth for this project. If a phase prompt and this file disagree, ask before coding.

## 1. What we are building

A mini ERP web app for a driver training department, built for a Generative AI course (Topic 5: "Dynamic Training Efficiency & Smart Calendar Optimiser").

- It tracks yearly training targets per course against actual completions.
- It forecasts which courses will miss their target and opens alerts.
- It reacts to disruptions (trainer sick, room closed), including ones a trainer types in plain English.
- A GenAI strategist agent proposes strategies. An OR-Tools CP-SAT solver turns each strategy into an exact plan. A constraint checker re-checks every plan.
- The best 3 plans are shown with trade-off tags and an LLM-written alert. A trainer approves one. Approved changes sync to Google Calendar.
- A simulated clock moves through the year so the app updates live.

Team: Manogna Raju, Kushi, Sathvika.

## 2. Core design rule

The LLM decides what kind of plan to try and writes everything a person reads. Plain code decides exactly which driver goes to which session.

## 3. Rules that never bend

1. The LLM never writes to the database. Only services write.
2. The LLM never sees or outputs database IDs for drivers, sessions or trainers. Prompts get aggregate counts or names. Code maps names to records.
3. Nationality is never sent to any LLM prompt.
4. Every plan is re-checked by `check_plan` on the server before it is stored as valid, and again before it is applied.
5. No plan changes the schedule until a trainer approves it.
6. "Now" is the simulated clock (`get_sim_now(db)`), never `datetime.now()`, except for real timestamps in logs (`created_at`).
7. Tests never call the network. Use `FakeLLMClient` for every LLM test. Mark live tests with `@pytest.mark.live` and skip them by default.
8. Every LLM call goes through `app/llm/router.py`. No module calls a provider directly.
9. Every LLM call, strategy, solver run, plan decision and data change made by the system is written to `audit_log` or `llm_calls`.
10. Never commit `.env`, API keys, Google credentials or `*.db` files.
11. Same seed means same data. All randomness uses a seeded `random.Random` or `numpy.random.Generator` passed in, never the global RNG.

## 4. Tech stack

| Layer | Choice |
|---|---|
| Backend | Python 3.12, FastAPI, SQLAlchemy 2.0 (typed `Mapped[]`), pydantic v2, pydantic-settings |
| Optimisation | Google OR-Tools CP-SAT (`ortools`) |
| Name matching | `rapidfuzz` |
| HTTP to LLMs | `httpx` (OpenAI-compatible chat completions) |
| Numbers | `numpy` (no pandas in the app path) |
| Frontend | React 18, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, Recharts, FullCalendar |
| Database | SQLite in development (`backend/training.db`), Postgres when deployed |
| Calendar | Google Calendar API with a service account |
| Tests | pytest (backend), Vitest (frontend) |

The developer works on Windows with PowerShell. Give PowerShell commands.

## 5. Folder layout

```
backend/
  app/
    main.py, config.py, database.py
    models/        master.py, scheduling.py, planning.py, llm.py, audit.py
    schemas/       pydantic request/response models, plan.py (Plan schema)
    routers/       one file per resource
    services/      tracking.py, forecasting.py, alerts.py, constraints.py, impact_digest.py,
                   ranking.py, resolver.py, decisions.py, calendar_sync.py, audit.py, fairness.py
    solver/        cp_model.py, greedy.py, candidates.py
    llm/           base.py, router.py, cache.py, providers.py, fake.py, schemas.py,
                   strategist.py, disruption_parser.py, explainer.py, reminders.py, reviewer.py,
                   prompts/ (versioned .txt prompt files)
    simulator/     rules.py, seed.py, engine.py, clock.py, scenarios.py, llm_text.py, report.py
    live/          bus.py (server-sent events)
  data/generated/  LLM-generated text data (committed JSON)
  scripts/         smoke tests, evals, reports
  tests/
frontend/src/
  pages/, components/, components/ui/, lib/ (api client, format helpers), hooks/
docs/              one markdown file per phase report
prompts/           phase prompts (for the team)
```

## 6. Domain model and constants

Defaults live in `backend/app/simulator/rules.py` and `backend/app/config.py`. Change them there only.

- Simulation year: 2026 (`SIM_YEAR`). The clock starts on 1 January.
- Drivers: about 300, fields `employee_code, name, nationality, shift (day | night | rotating), depot, hire_date, is_active`.
- Depots: 3 (Al Quoz, Jebel Ali, Al Qusais).
- Shifts: day 06:00 to 14:00, night 22:00 to 06:00, rotating alternates day and night each week (week number of the year decides).
- Trainers: 12, each qualified for a subset of courses (`trainer_courses`), `max_sessions_per_week` default 5.
- Rooms: 4, each with a capacity.
- Courses: 6 (for example Defensive Driving, First Aid, Fuel Efficiency, EV Handling, Hazmat Awareness, Customer Service), fields `code, name, duration_hours, default_capacity, is_mandatory`.
- Training targets: one row per course per year, `target_completions`.
- Sessions: `course, trainer, room, start, end, capacity, status (scheduled | completed | cancelled), source (seed | plan | manual), google_event_id`.
- Enrollments: `driver, session, status (booked | attended | no_show | cancelled)`. A completion = an `attended` enrollment.
- Driver absences: `driver, start_date, end_date, reason`.
- Session slot grid: Sunday to Thursday, start 09:00, 14:00 or 18:00.
- Lead time: a new or changed booking must start at least 48 hours after sim now.

Hard booking rules (each has a violation code, see Phase 5):
capacity, driver active, driver not absent, not on shift during the session, night-shift driver cannot start before 12:00, at most 1 session per driver per day, at least 12 hours between the end of one session and the start of the next for the same driver, no double booking, not already completed this course this year, not already booked in this course, session is scheduled and in the future, lead time.
New-session rules: slot grid, trainer qualified for the course, trainer free, trainer weekly load, room free, room capacity, lead time.

## 7. Pipeline

1. Detect (code): weekly forecast opens or updates an alert with a shortfall type (`capacity_gap | attendance_gap | pool_gap`). Disruptions also update alerts.
2. Disruption parser (LLM): typed text to structured event. Resolver (code, rapidfuzz) maps names to records.
3. Impact digest (code): counts only, no names, no IDs.
4. Strategist agent (LLM): 5 strategy specs in one call, then one refine round after seeing solver scores (max 2 rounds).
5. Solver (code): CP-SAT turns each spec into a plan in the Plan schema.
6. Constraint checker (code): independent re-check.
7. Pareto ranking (code): up to 3 plans with trade-off tags.
8. Explainer (LLM): alert text, grounded against a fact sheet.
9. Approve (human): re-check, apply in one transaction, queue calendar sync.
Side path: Driver reminders (LLM) for drivers likely to miss a session.

## 8. LLM setup

- Providers (all OpenAI-compatible chat completions): Groq, Gemini (OpenAI-compatible endpoint), Ollama (local). Last fallback: deterministic templates and rule-based strategies.
- Tasks and default models (set in `.env`):

| Task | Groq model | Notes |
|---|---|---|
| `strategist` | `STRATEGIST_MODEL=openai/gpt-oss-120b` | temperature 0.8 |
| `synth` | `SYNTH_MODEL=openai/gpt-oss-120b` | one-time data generation |
| `parser` | `PARSER_MODEL=openai/gpt-oss-20b` | temperature 0 |
| `explainer` | `EXPLAINER_MODEL=openai/gpt-oss-20b` | temperature 0.3 |
| `reminders` | `REMINDER_MODEL=openai/gpt-oss-20b` | temperature 0.5 |
| `reviewer` | `REVIEWER_MODEL=openai/gpt-oss-20b` | optional |

- Gemini model: `GEMINI_MODEL` (default `gemini-flash-lite-latest`; confirm the exact name in Google AI Studio). Ollama model: `OLLAMA_MODEL=qwen2.5:7b`.
- JSON mode on every call. Every response is validated with a pydantic schema from `app/llm/schemas.py`.
- Cache: on by default for `synth`, `parser`, `explainer`. For `strategist`, the cache key includes a `sample_nonce` so fresh runs stay random; demo mode replays cached runs.
- Prompts live in `app/llm/prompts/<task>_v<N>.txt`. Bump the version when a prompt changes. Store `prompt_version` on every call.

## 9. Conventions

- Services take a `Session` and plain arguments, return dataclasses or pydantic models. Routers stay thin.
- API under `/api/...`. Errors return `{"detail": str, "code": str}`.
- Times: store naive datetimes in local Dubai time (the simulator is single-timezone). Format in the UI as `Sun 11 Jan, 09:00`.
- Money and percentages: percentages as 0 to 1 floats in the API, formatted in the UI.
- UI wording is plain English for a trainer, not a developer. No IDs shown to users except employee codes.
- Every phase ends with: tests green, a short `docs/phase_XX_report.md`, this file's status table updated, one commit per logical step.

## 10. How to run (Windows PowerShell)

```powershell
# backend
cd backend
py -3.12 -m venv .venv               # "python" may be a newer version on this machine
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload        # http://localhost:8000/docs
pytest -q

# frontend
cd frontend
npm install
npm run dev                          # http://localhost:5173
```

## 11. Phase status

| # | Phase | Status |
|---|---|---|
| 0 | Foundation | Done |
| 1 | LLM layer | Not started |
| 2 | Synthetic data + simulator | Not started |
| 3 | ERP pages | Not started |
| 4 | Tracking + forecast | Not started |
| 5 | Constraint checker | Not started |
| 6 | Solver | Not started |
| 7 | Strategist agent | Not started |
| 8 | Disruption parser | Not started |
| 9 | Ranking + explainer + alerts inbox | Not started |
| 10 | Driver reminders | Not started |
| 11 | Calendar sync + live updates | Not started |
| 12 | Responsible AI | Not started |
| 13 | Evaluation + deploy | Not started |
