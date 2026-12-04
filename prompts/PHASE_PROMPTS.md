# Training Optimiser v2: Claude Code phase prompts

How to use this file:
1. Put `CLAUDE.md` in the repo root before Phase 0.
2. Run one phase at a time. Paste the whole prompt for that phase into Claude Code.
3. Let Claude Code show its plan first (plan mode). Approve it, then let it build.
4. Do not start the next phase until the "Done when" checks pass.
5. If something breaks, paste the error back into the same Claude Code session first. If it stays stuck, bring the error and the phase number back to Claude chat.

Every prompt starts with the same preamble. It is repeated in each phase so you can paste one block at a time.

Phases that need an API key: 1 (to run the live smoke test), 2 (LLM text step), 7, 8, 9, 10, 12 (reviewer). Phase 11 needs the Google Calendar credentials.

---

## Phase 0: Foundation

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything in this prompt is unclear or conflicts with CLAUDE.md, ask before coding.

PHASE 0: FOUNDATION

Goal: an empty but working full-stack skeleton with the complete database schema, so every later phase only adds logic.

Build:

1. Repo basics
   - .gitignore (Python, Node, .env, *.db, .venv, node_modules, credentials/*.json, __pycache__, dist).
   - prompts/ folder (I will put the phase prompts there), docs/ folder.

2. Backend (backend/)
   - requirements.txt with pinned versions: fastapi, uvicorn[standard], sqlalchemy>=2, pydantic>=2, pydantic-settings, httpx, numpy, ortools, rapidfuzz, python-dotenv, pytest, pytest-asyncio, google-api-python-client, google-auth. Check each installs on Python 3.12 Windows.
   - app/config.py: Settings class (pydantic-settings) reading backend/.env. Include every variable in .env.example below, with defaults.
   - backend/.env.example:
       DATABASE_URL=sqlite:///./training.db
       SIM_YEAR=2026
       SEED=42
       GROQ_API_KEY=
       GROQ_BASE_URL=https://api.groq.com/openai/v1
       GEMINI_API_KEY=
       GEMINI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
       GEMINI_MODEL=gemini-flash-lite-latest
       OLLAMA_BASE_URL=http://localhost:11434/v1
       OLLAMA_MODEL=qwen2.5:7b
       PROVIDER_ORDER=groq,gemini,ollama
       STRATEGIST_MODEL=openai/gpt-oss-120b
       SYNTH_MODEL=openai/gpt-oss-120b
       PARSER_MODEL=openai/gpt-oss-20b
       EXPLAINER_MODEL=openai/gpt-oss-20b
       REMINDER_MODEL=openai/gpt-oss-20b
       REVIEWER_MODEL=openai/gpt-oss-20b
       REVIEWER_ENABLED=false
       LLM_TIMEOUT_SECONDS=60
       LLM_CACHE_ENABLED=true
       LLM_DEMO_MODE=false
       GROQ_TPM_LIMIT=8000
       GROQ_TPD_LIMIT=200000
       GOOGLE_SERVICE_ACCOUNT_FILE=credentials/service_account.json
       GOOGLE_CALENDAR_ID=
       CALENDAR_SYNC_ENABLED=false
       PLANNER_HORIZON_DAYS=42
       PLANNER_MIN_LEAD_HOURS=48
       SOLVER_TIME_LIMIT_SECONDS=3
   - app/database.py: engine, SessionLocal, Base, get_db dependency. SQLite with foreign keys on.
   - app/models/: all tables below as SQLAlchemy 2.0 typed models, with indexes on foreign keys and on (session.start), (enrollment.driver_id), (alert.status).

   Master data (models/master.py):
     depots(id, name)
     drivers(id, employee_code unique, name, nationality, shift, depot_id, hire_date, is_active)
     trainers(id, name, max_sessions_per_week, is_active)
     trainer_courses(trainer_id, course_id) composite PK
     rooms(id, name unique, depot_id, capacity)
     courses(id, code unique, name, duration_hours, default_capacity, is_mandatory)
     training_targets(id, course_id, year, target_completions) unique(course_id, year)

   Scheduling (models/scheduling.py):
     sessions(id, course_id, trainer_id, room_id, start, end, capacity, status, source, google_event_id nullable, created_at)
     enrollments(id, driver_id, session_id, status, created_at, updated_at) unique(driver_id, session_id)
     driver_absences(id, driver_id, start_date, end_date, reason)
     sim_state(id=1, now, started_at, seed)

   Planning (models/planning.py):
     alerts(id, course_id, status [open, planning, plans_ready, approved, rejected, resolved, no_valid_plans], risk_level, shortfall_type, details JSON, opened_at, updated_at, resolved_at)
     forecast_snapshots(id, course_id, sim_date, attended, target, projected, low, high, p_hit, risk_level, details JSON)
     disruption_events(id, source [simulator, typed], raw_text nullable, event_type, payload JSON, resolution JSON, status [parsed, needs_confirmation, applied, rejected, failed], created_at)
     planner_runs(id, alert_id, status [queued, running, done, failed], n_rounds, n_specs, n_plans_valid, total_tokens, duration_ms, error, created_at)
     strategy_specs(id, run_id, round, index, spec JSON, is_valid, is_duplicate, source [llm, fallback], created_at)
     plans(id, run_id, spec_id nullable, source [solver, greedy], actions JSON, plan_hash, is_valid, violations JSON, scores JSON, solver_stats JSON, is_pareto, rank, tag, status [proposed, approved, rejected, superseded], created_at)
     reminders(id, driver_id, session_id, text, group [treatment, control], status, created_at)
     calendar_outbox(id, session_id, action [create, update, delete], status [pending, done, failed], attempts, last_error, created_at)

   LLM + audit (models/llm.py, models/audit.py):
     llm_calls(id, task, provider, model, prompt_version, cache_hit, input_tokens, output_tokens, latency_ms, status [ok, invalid_json, schema_error, rate_limited, error, fallback], error, related_type, related_id, created_at)
     llm_cache(key PK, task, model, prompt_version, response JSON, created_at)
     audit_log(id, actor [system, agent, trainer, simulator], action, entity_type, entity_id, details JSON, sim_time, created_at)

   - Create tables on startup (Base.metadata.create_all). No Alembic for now.
   - app/main.py: FastAPI app, CORS for http://localhost:5173, router include pattern.
   - routers/health.py: GET /api/health returns {"status":"ok","database":"ok","tables":<count>}.
   - tests/conftest.py: in-memory SQLite fixture, TestClient fixture.
   - tests/test_health.py, tests/test_models.py (create one row in each table and read it back).

3. Frontend (frontend/)
   - Vite + React + TypeScript + Tailwind + React Router + TanStack Query.
   - Install recharts and @fullcalendar/react with daygrid/timegrid now (used later).
   - src/lib/api.ts: fetch wrapper with base URL from VITE_API_URL (default http://localhost:8000).
   - Layout with a left sidebar and these routes (placeholder pages with a title and one line of what will be there): Dashboard, Courses, Master data, Calendar, Alerts, Disruptions, Reminders, Fairness, Audit log, LLM usage, Simulation.
   - Top bar: app name, simulated date (placeholder), and an API status dot (green when /api/health is ok, red otherwise).
   - A small design system in src/components/ui/: Button, Card, Badge, Table, EmptyState, LoadingState, ErrorState. Neutral grey palette, one accent colour, rounded-lg, text-sm. Keep it simple and consistent.
   - frontend/.env.example with VITE_API_URL=http://localhost:8000.

4. Docs
   - README.md already exists; do not rewrite it. Add a "Run it" section only if missing.
   - docs/phase_00_report.md: what was built, table count, how to run.
   - Update the status table in CLAUDE.md.

Done when:
- uvicorn starts, /api/health returns ok with the right table count.
- pytest passes.
- npm run dev shows the layout, all routes load, the API dot is green with the backend running and red without it.
- npm run build succeeds with no type errors.
```

---

## Phase 1: LLM layer

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 1: LLM LAYER

Goal: one reliable way to call any LLM, with provider fallback, JSON validation, caching, token budgeting and logging. No feature uses it yet except a smoke test.

Build in backend/app/llm/:

1. base.py
   - LLMRequest: task, messages (list of {role, content}), temperature, max_tokens, response_schema (a pydantic model class), prompt_version, cache_policy [use, bypass, replay_only], sample_nonce (optional str), related_type, related_id.
   - LLMResult: parsed (pydantic instance), raw_text, provider, model, cache_hit, input_tokens, output_tokens, latency_ms, fallback_used (bool).
   - LLMError(kind) with kinds: rate_limited, timeout, http_error, invalid_json, schema_error, unavailable, budget_exceeded.

2. providers.py
   - OpenAICompatibleProvider(name, base_url, api_key, model_for_task: dict) using httpx.
   - POST {base_url}/chat/completions with model, messages, temperature, max_tokens, response_format={"type":"json_object"}.
   - Read token usage from the response "usage" field if present; otherwise estimate tokens as len(text)/4.
   - Map 429 to rate_limited (keep retry-after), timeouts to timeout, 5xx to http_error.
   - Build three providers from settings: groq (task models from STRATEGIST_MODEL etc.), gemini (GEMINI_MODEL for every task), ollama (OLLAMA_MODEL for every task). A provider with no API key is skipped (Ollama needs no key; check it is reachable with a 2 second GET to /models, cache that result for 60 seconds).
   - Check the current Groq, Gemini OpenAI-compatible and Ollama docs for the exact JSON mode parameter. If a provider rejects response_format, retry once without it and parse the first JSON object in the text.

3. cache.py
   - Key = sha256 of canonical JSON of {task, prompt_version, model, messages, temperature, sample_nonce}.
   - get/put on llm_cache table. cache_policy "use" reads and writes, "bypass" only writes, "replay_only" reads and raises unavailable on a miss.
   - When LLM_DEMO_MODE=true, every call uses replay_only first and falls back to live only if missing.

4. budget.py
   - Per (provider, model) rolling counters for tokens per minute and per day, kept in memory and rebuilt from llm_calls on startup for the current day.
   - before_call(provider, model, estimated_tokens) returns ok or skip. Limits from GROQ_TPM_LIMIT and GROQ_TPD_LIMIT for Groq; no limit for Ollama; Gemini limits configurable but off by default.

5. router.py: call(request) -> LLMResult
   - Order: cache (per policy), then providers in PROVIDER_ORDER, skipping any the budget says to skip.
   - Per provider: one retry on timeout or 5xx after 1 second. On 429 with retry-after <= 5 seconds wait and retry once, otherwise move to the next provider.
   - Validate JSON with the request's response_schema. On invalid JSON or schema error, send one repair message ("Your last reply was not valid. Error: <error>. Reply with only the corrected JSON.") to the same provider. If still invalid, move to the next provider.
   - If every provider fails, raise LLMError("unavailable"). Callers decide their own deterministic fallback.
   - Log every attempt to llm_calls (including failed ones and cache hits) with tokens and latency.
   - Never log API keys. Do not store full prompts in llm_calls; store only prompt_version and a short preview (first 200 characters of the last user message).

6. fake.py
   - FakeLLMClient(script) that the router can use instead of real providers (dependency injection). Script maps task to a list of responses (dict or raw string or an LLMError to raise), consumed in order. Records every request it received so tests can assert on prompts.

7. prompts/ folder with a loader: load_prompt(task, version) reads app/llm/prompts/{task}_v{version}.txt and fills {placeholders} with str.format.

8. schemas.py: start with a SmokeTestReply(model): {"ok": bool, "echo": str}. Later phases add their schemas here.

9. Router endpoint and script
   - GET /api/llm/usage: totals per task, provider and model for today and all time (calls, tokens, cache hits, failures, average latency).
   - GET /api/llm/providers: which providers are configured and reachable (never return keys).
   - scripts/llm_smoke.py: one smoke call per configured provider asking for {"ok": true, "echo": "<word>"}, prints provider, model, tokens, latency. Uses cache_policy bypass.

10. Frontend: LLM usage page with a table of the /api/llm/usage numbers and the provider status list.

Tests (tests/test_llm_router.py), all with FakeLLMClient, no network:
- Cache hit returns cached result with 0 tokens and logs cache_hit.
- Different sample_nonce gives a cache miss.
- Rate limit on provider 1 falls through to provider 2 and fallback_used is true.
- Invalid JSON then valid repair works on the same provider.
- Invalid twice moves to the next provider.
- All providers fail raises unavailable.
- Budget skip: a provider over its token limit is skipped.
- replay_only miss raises unavailable.
- llm_calls rows are written for every attempt; no API key text in any row.

Docs: docs/phase_01_report.md with a short design note and the smoke test output. Update CLAUDE.md status.

Done when:
- pytest passes with no network access.
- python -m scripts.llm_smoke works for every provider I have configured (Groq, Gemini, Ollama).
- The LLM usage page shows the smoke calls.
```

---

## Phase 2: Synthetic data and simulator

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 2: SYNTHETIC DATA AND SIMULATOR

Goal: a realistic, reproducible year of training data, plus a simulated clock that streams attendance and disruptions day by day. The synthetic data generator is a graded generative component, so it has two parts: numbers from seeded code, text from the LLM.

Part A: seeded data (app/simulator/rules.py, seed.py)
- All constants in rules.py: SIM_YEAR, depots, shift hours, slot grid, course list (code, name, duration_hours, default_capacity, is_mandatory, yearly target), room list, trainer count, driver count, nationality mix, show-up base rates by shift (for example day 0.88, rotating 0.80, night 0.70), weekly no-show noise, absence rates, disruption rates.
- seed.py: python -m app.simulator.seed --seed 42 --reset
  - Creates depots, rooms, 6 courses, yearly targets, 12 trainers with 2 to 4 qualified courses each (every course has at least 3 qualified trainers), ~300 drivers with names from a name list per nationality, shifts and depots.
  - Creates a full-year session calendar on the slot grid that is deliberately imperfect so alerts happen. Build in scenarios (scenarios.py):
      capacity_gap: one course has too few sessions for its target.
      attendance_gap: one course has mostly 09:00 sessions while many eligible drivers are night shift, so show-up is low.
      pool_gap: one course has a target close to the number of eligible drivers who have not completed it.
      healthy: the other courses are on track.
  - Books drivers into sessions for the first few weeks only (bookings for later weeks happen as the year runs, through a simple booking policy in the engine).
  - Same seed gives identical data (test it with a hash of all rows).

Part B: LLM-generated text (app/simulator/llm_text.py)
- python -m app.simulator.llm_text --seed 42
- Uses the router with task "synth" and cache_policy "use". Writes JSON files to backend/data/generated/ which are committed, so seeding never needs an LLM.
- Generate:
  1. absence_reasons.json: 60 short, varied reasons a driver misses training (sick child, vehicle breakdown on route, called in for extra shift, etc.), each tagged with a category [health, family, work, transport, other]. The simulator samples from these when it records an absence or no-show reason.
  2. driver_notes.json: for 40 driver profiles (shift, depot, years of service only, no names, no nationality), one sentence of work context (for example "prefers afternoon sessions after night shifts"). Used as flavour text on the driver page.
  3. disruption_messages.json: the parser test set. Steps: code samples 60 structured disruption events from the seeded data (types: trainer_absent, room_closed, session_cancelled, driver_absent; with real trainer, room, course and driver names and real dates relative to a given "today"). For each, the LLM writes the message a trainer or supervisor would type in a chat. Ask for variety: formal and casual, typos, first names only, relative dates ("next Tue", "till the 20th"), some with two facts in one message. Store message text + the structured event as the label. Make 10 of them deliberately hard (misspelled names, ambiguous first names).
- Validate each output with a pydantic schema. Reject and regenerate any item that leaks an ID or a nationality.
- Write docs/synthetic_text_report.md: counts, 10 sample items per file, a simple diversity measure (distinct bigrams / total bigrams), tokens used.

Part C: simulator engine (app/simulator/clock.py, engine.py)
- get_sim_now(db), set on sim_state.
- advance(db, days) runs day by day:
  - Marks sessions that ended as completed and sets each booking to attended or no_show. Show-up probability = base rate by shift, lower when the session clashes with the driver's shift pattern, lower for night-shift drivers in morning sessions, plus a small per-driver random effect fixed at seed time, plus REMINDER_EFFECT later (Phase 10, keep a hook that returns 0 for now).
  - Samples driver absences and random disruptions (trainer_absent, room_closed, session_cancelled) at the configured rates. Simulator disruptions are written to disruption_events with source "simulator" and applied directly (cancel affected sessions, cancel their enrollments).
  - Weekly booking policy: every Saturday, fill free seats in the next 3 weeks with eligible drivers who have not completed the course (simple rule, no optimisation), so the pipeline keeps moving.
  - After every simulated Saturday, call a hook on_week_end(db, sim_now) that does nothing yet (Phase 4 plugs the forecast in).
  - Every change by the simulator is written to audit_log with actor "simulator".
- API: GET /api/sim/state, POST /api/sim/advance {days} (max 28), POST /api/sim/reset {seed}, GET /api/sim/progress (attended vs target per course so far).
- Frontend Simulation page: current sim date, buttons "Next day", "Next week", "Next 4 weeks", "Reset", a progress table per course. Top bar shows the sim date.

Part D: report
- python -m app.simulator.report writes docs/synthetic_data_report.md: counts per table, sessions per course, drivers by shift and depot, show-up rate by shift and by session hour after simulating 26 weeks, and which scenario each course has. Include a sentence per scenario confirming it shows up in the numbers.

Tests:
- Same seed gives same data hash; different seed differs.
- Every course has at least 3 qualified trainers. Every seeded session is on the slot grid and in a qualified trainer's course list. No room double booking.
- advance(7) moves the clock 7 days and marks past sessions completed.
- Night-shift drivers show up less to 09:00 sessions than to 14:00 sessions over a simulated quarter (statistical test with a fixed seed).
- llm_text with FakeLLMClient writes files that pass validation and contain no IDs or nationality words.

Done when:
- Seed, llm_text and report all run. The generated JSON files are committed.
- The Simulation page moves time and progress numbers change.
- Tests pass.
- docs/phase_02_report.md written, CLAUDE.md status updated.
```

---

## Phase 3: ERP pages

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 3: ERP PAGES (CRUD + CALENDAR)

Goal: a usable admin app for the training department's data.

Backend:
- CRUD routers with pagination (limit, offset, total), search and filters:
  /api/drivers (filters: depot, shift, active, search by name or employee code)
  /api/trainers (with qualified course ids)
  /api/rooms
  /api/courses (with this year's target)
  /api/sessions (filters: course, trainer, room, date range, status)
  /api/enrollments (filters: session, driver, status)
  /api/drivers/{id}/absences
- Validation in services, not routers. Creating or editing a session must respect the slot grid, trainer qualification, room capacity and no trainer or room double booking. Return 409 with a clear code and message when it does not.
- Deleting a driver or trainer with future bookings is blocked (409); deactivate instead.
- Every create, update, delete through the API writes audit_log with actor "trainer".
- GET /api/calendar?start&end&course_id&depot returns sessions with fill rate (booked / capacity) for the calendar.

Frontend:
- Master data page with tabs: Drivers, Trainers, Rooms, Courses, Sessions. Each tab: searchable, sortable table with pagination, a drawer to view details, a form modal to create or edit, confirm dialog for delete or deactivate, toast for success and error.
- Driver drawer: profile, depot, shift, upcoming bookings, completed courses, absences, and the generated driver note if one matches the profile.
- Session drawer: details, roster with booking status, fill rate bar.
- Calendar page: FullCalendar week and month views, sessions coloured by fill rate (low, medium, full, cancelled), filters for course and depot, click opens the session drawer.
- Use TanStack Query with query keys per resource so later phases can invalidate them on live updates.

Tests:
- Backend: CRUD happy paths, 409 cases (off-grid slot, unqualified trainer, trainer double booking, room double booking, delete with future bookings), pagination totals, audit rows written.
- Frontend: one Vitest test for the fill rate colour helper and one for date formatting.

Done when:
- You can create, edit and deactivate records from the UI and see them on the calendar.
- Tests pass, npm run build succeeds.
- docs/phase_03_report.md written, CLAUDE.md status updated.
```

---

## Phase 4: Tracking and forecast

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 4: TRACKING AND FORECAST

Goal: target vs actual per course, a year-end forecast with uncertainty, risk levels, shortfall types and alerts. This is the "detect" step of the pipeline.

Backend (app/services/tracking.py, forecasting.py, alerts.py):

1. Tracking
   - Per course: target, attended so far, target pace to date (linear target line through the year, or weighted by working weeks), behind or ahead of pace, booked seats in future sessions, free seats in future sessions, eligible drivers who have not completed the course.
   - Cumulative series per week: actual attended vs target pace (for charts).

2. Forecast (pipeline forecast)
   - Show-up rate per course: EWMA over past weeks (alpha 0.3) with shrinkage toward the fleet rate when there are few observations.
   - Fill rate for future free seats: EWMA of how many free seats got filled in past weeks.
   - Projected year-end completions = attended + booked future seats x show-up + free future seats x fill rate x show-up.
   - Uncertainty: treat each future seat as a Bernoulli trial, sum variances; 90% range from the normal approximation; p_hit = P(final >= target).
   - Cap the projection by the number of eligible drivers left (pool cap).
   - Risk level: achieved (already at target), high (p_hit < 0.5), medium (0.5 to 0.8), low (> 0.8), insufficient_data (fewer than 3 completed sessions).
   - Shortfall type for medium and high: capacity_gap (free + booked seats too few even at 100% show-up), attendance_gap (seats enough but show-up drags the forecast below target), pool_gap (eligible drivers left fewer than the remaining gap).
   - Structured reasons list (code + numbers), for example {"code":"low_show_up","value":0.62,"fleet":0.81}.

3. Alerts
   - Plug into the simulator's on_week_end hook: store a forecast snapshot per course, then open, update or auto-resolve alerts.
   - One active alert per course. Open when risk is medium or high. Update details when the numbers change. Auto-resolve when risk becomes low or achieved for 2 weeks in a row.
   - An alert in planning, plans_ready or approved status is not overwritten; it gets a "stale" flag in details if the forecast moves a lot.
   - Disruption hook: recompute_course(db, course_id) callable from Phase 8.
   - Every alert change writes audit_log with actor "system".

4. API
   - GET /api/tracking/summary (fleet totals, courses by risk level)
   - GET /api/tracking/courses (one row per course with forecast)
   - GET /api/tracking/courses/{id} (detail + weekly series + reasons + snapshots)
   - POST /api/tracking/recompute
   - GET /api/alerts, GET /api/alerts/{id}

5. Backtest script
   - python -m scripts.forecast_backtest --seeds 42 1 2: at weeks 10, 20, 30, 40 compare the pipeline forecast against a naive run-rate forecast and a linear trend, measured against the true year-end result. Report mean absolute error and how often the true value fell inside the 90% range. Write docs/forecast_backtest.md.

Frontend:
- Dashboard: summary cards (courses at risk, fleet completion %, open alerts), a table of courses with progress bar, forecast range, p_hit, risk badge, shortfall type, and a chart of actual vs target pace.
- Course detail page: cumulative chart (actual, target pace, forecast range band), reasons in plain English, upcoming sessions with fill rates, alert link.
- Alerts page: list of alerts with risk and status (planning buttons come in Phase 7).

Tests:
- Forecast math on small hand-made cases (known answer).
- Risk level and shortfall type classification for each type.
- Alert open, update, auto-resolve over simulated weeks.
- With seed 42, after 20 simulated weeks the capacity_gap and attendance_gap scenario courses are medium or high risk, and the healthy ones are not.

Done when:
- After advancing 20 weeks on the Simulation page, the dashboard shows the at-risk courses with sensible reasons and open alerts.
- Backtest report written, pipeline forecast beats run-rate on mean absolute error.
- Tests pass. docs/phase_04_report.md written, CLAUDE.md status updated.
```

---

## Phase 5: Constraint checker

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 5: CONSTRAINT CHECKER

Goal: a deterministic, read-only checker that says exactly why a plan breaks the rules. It is built before the solver and the LLM, and it is the final judge of every plan.

1. Plan schema (app/schemas/plan.py)
   - Plan(course_id, alert_id, actions: list[Action]) with max 60 actions.
   - Actions (discriminated union on "type"):
       enroll_driver(driver_id, session_ref)
       move_driver(driver_id, from_session_id, to_session_ref)
       add_session(temp_ref "new:1".."new:4", course_id, trainer_id, room_id, start, end, capacity)
   - session_ref is either an existing session id (int) or a temp_ref from an add_session earlier in the same plan.
   - parse_plan(raw) returns Plan or a list of schema errors.

2. Checker (app/services/constraints.py)
   - load_snapshot(db, plan, now): one batch read of every driver, session, trainer, room, booking, absence the plan touches. No queries inside rule functions.
   - Apply actions in order on the snapshot (add_session creates a temp session; move frees the old seat first), then run rules.
   - Rule functions are small pure functions returning a list of Violation(code, category, message, action_index, entity_type, entity_id).
   - Booking rule codes: UNKNOWN_DRIVER, UNKNOWN_SESSION, INACTIVE_DRIVER, DRIVER_ABSENT, SESSION_NOT_SCHEDULED, SESSION_IN_PAST, LEAD_TIME, WRONG_COURSE, ALREADY_COMPLETED, ALREADY_BOOKED_COURSE, OVER_CAPACITY, DRIVER_ON_SHIFT, NIGHT_SHIFT_MORNING, DRIVER_DOUBLE_BOOKED, MAX_SESSIONS_PER_DAY, MIN_REST_GAP, MOVE_NOT_BOOKED.
   - New session rule codes: UNKNOWN_TRAINER, UNKNOWN_ROOM, TRAINER_NOT_QUALIFIED, OFF_GRID_SLOT, BAD_DURATION, TRAINER_DOUBLE_BOOKED, TRAINER_WEEKLY_LOAD, ROOM_DOUBLE_BOOKED, ROOM_CAPACITY, NEW_SESSION_TOO_SMALL (fewer than 4 drivers booked in the same plan), BAD_TEMP_REF.
   - Plan-level: TOO_MANY_ACTIONS, DUPLICATE_ACTION, EMPTY_PLAN.
   - Categories: hallucination (unknown ids), availability, shift, rest, capacity, trainer, room, schedule, schema.
   - check_plan(db, plan, now) -> CheckResult(is_valid, violations, summary counts by category).
   - Public helpers used later by the solver: driver_can_book(snapshot, driver, session_info) and trainer_can_run(snapshot, trainer, slot) that call the same rule lists, so the solver can never offer something the checker refuses.

3. API: POST /api/constraints/check (dry run, writes nothing).

4. Docs: docs/constraint_rules.md listing every code, its category, the exact rule, and an example.

Tests (tests/test_constraints.py):
- One passing and one failing test per rule code (use small hand-built fixtures, not the seeded year).
- Order matters: a move frees a seat that a later enroll uses.
- Temp refs: enroll into "new:1" works only if add_session new:1 comes earlier.
- The checker never writes to the database (row counts identical before and after).
- driver_can_book agrees with check_plan on 200 random (driver, session) pairs from the seeded data.

Done when:
- Every rule code has a passing and failing test.
- The dry-run endpoint returns clear violations for a hand-written bad plan.
- docs/phase_05_report.md written, CLAUDE.md status updated.
```

---

## Phase 6: Solver

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 6: SOLVER (NO LLM)

Goal: given an alert and a strategy spec, produce an exact plan that always passes the checker. Also a simple greedy baseline for comparison and fallback.

1. StrategySpec schema (app/llm/schemas.py, used here with hand-written specs; the LLM fills it in Phase 7)
   - name: str (max 40 chars)
   - levers: list of [fill_free_seats, move_to_fitting_shift_slot, add_sessions, larger_sessions, prefer_high_show_up, use_evening_slots], at least 1
   - priority: ordered list of [unbooked_first, high_show_up_first, earliest_session_first, spread_depots, spread_shifts]
   - target_shift: [any, day, night, rotating]
   - weights: {gap_closed, p_hit, changes, trainer_load, fairness}, each 0 to 1, normalised to sum 1 by the solver
   - caps: {max_new_sessions 0 to 4, max_moves_per_driver 0 to 1, max_group_share 0.3 to 1.0}
   - rationale: str (max 300 chars)

2. Candidates (app/solver/candidates.py)
   - Horizon: from sim now + PLANNER_MIN_LEAD_HOURS to sim now + PLANNER_HORIZON_DAYS.
   - Existing sessions of the course in the horizon with free seats.
   - Candidate new sessions: every slot-grid time in the horizon x qualified trainer x room where trainer_can_run passes. Keep the best 30 by number of eligible drivers who can attend.
   - Driver candidates: active drivers who have not completed the course, not absent, plus drivers already booked in a future session of this course (they can be moved).
   - Allowed pairs (driver, session or candidate new session) where driver_can_book passes. Use the checker helpers only.
   - Predicted show-up per pair from the Phase 4 model (course rate adjusted by shift and session hour).

3. CP-SAT model (app/solver/cp_model.py): solve(db, alert, spec, seed) -> SolverResult(plan, stats, scores)
   - x[d,s] = 1 if driver d is assigned to session s (existing or candidate). For already-booked drivers, their current session is one of the options; picking a different one is a move.
   - open[k] = 1 if candidate new session k is created.
   - Constraints:
     - each driver at most 1 session of this course in the horizon
     - capacity per existing session (minus bookings not in the model) and per new session
     - x[d,k] <= open[k]; sum over d of x[d,k] >= 4 x open[k]
     - trainer weekly load including existing sessions; no trainer or room used twice at the same time across new sessions
     - drivers' conflicts across candidate sessions (same day, rest gap) using pairwise constraints
     - lever switches: no new sessions unless add_sessions; no moves unless move_to_fitting_shift_slot; evening slots only if use_evening_slots; larger_sessions allows new sessions up to room capacity, otherwise course default capacity
     - caps: sum open <= max_new_sessions; moves per driver <= max_moves_per_driver; changes in any single shift or depot group <= max_group_share x total changes (only when total changes >= 5)
     - target_shift: if not any, new enrolments only for that shift
   - Objective (integers, scaled by 1000): weights.gap_closed x expected completions gained (capped at the remaining gap) + weights.p_hit x a piecewise-linear approximation of p_hit gain - weights.changes x number of moves - weights.trainer_load x new session hours - weights.fairness x the largest group's change count. Priority list adds small tie-break terms.
   - Parameters: max_time_in_seconds = SOLVER_TIME_LIMIT_SECONDS, random_seed = seed, num_workers = 4.
   - Return the plan in the Plan schema, plus stats (status, objective, wall time, number of variables) and scores (expected_gain, p_hit_after, n_moves, n_enrolls, n_new_sessions, trainer_hours, fairness_gap, changes by shift and depot).
   - If infeasible or no improvement is possible, return an empty plan with the reason.

4. Greedy baseline (app/solver/greedy.py)
   - Fill free seats in the emptiest sessions first with the highest predicted show-up drivers, then add up to 2 new sessions in the slots where the most drivers can attend. Same Plan schema, same scores. Used as the eval baseline and as a fallback when the LLM is unavailable.

5. Scoring (app/services/ranking.py, scores only for now)
   - score_plan(db, alert, plan) computes the scores above independently of the solver (the solver's own numbers are cross-checked against these).

6. Script and API
   - python -m scripts.solver_eval --seed 42 --weeks 20 --alerts all: for each open alert run 5 hand-written specs (one per lever focus) plus greedy. Check every plan with check_plan. Print a table: spec, status, time, expected gain, p_hit before and after, moves, new sessions, fairness gap, valid.
   - POST /api/solver/try {alert_id, spec} for debugging (returns plan, scores, check result; writes nothing).

Tests:
- On small hand-built fixtures: the solver respects capacity, shift, rest and trainer load; levers switched off produce no moves or no new sessions; caps are respected.
- On seed 42 after 20 weeks: 50 random (alert, spec) solves, 100% pass check_plan; every solve under the time limit.
- Solver expected gain >= greedy expected gain on at least 80% of alerts with the "gap_closed" focused spec.
- Same seed and spec gives the same plan.

Done when:
- solver_eval runs and shows 100% valid plans.
- Tests pass. docs/phase_06_report.md written with the eval table, CLAUDE.md status updated.
```

---

## Phase 7: Strategist agent

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 7: STRATEGIST AGENT (MAIN GENERATIVE COMPONENT)

Goal: the LLM generates diverse strategies, the solver turns each into a plan, and the LLM refines its strategies once after seeing results.

1. Impact digest (app/services/impact_digest.py)
   - build_digest(db, alert) -> dict with only counts and rates, no names, no ids, no nationality:
     course name, target, attended, gap, p_hit, risk level, shortfall type, reasons (plain words + numbers), weeks left, free seats in horizon, booked seats in horizon, eligible drivers not booked (by shift and depot counts), show-up rate by shift and by session hour, trainer hours available in horizon, candidate new-session slots available, which levers are possible (for example add_sessions false if no trainer is free).
   - Target size about 1,200 tokens. Add a test that fails if the digest contains any driver name, employee code, the word "nationality", or a key ending in "_id".

2. Strategist (app/llm/strategist.py), prompt files strategist_v1.txt and strategist_refine_v1.txt
   - Round 1: system prompt explains the role, the levers, priorities, weights and caps in plain words, with one example spec. User message = digest as compact JSON. Ask for exactly 5 specs as {"strategies":[...]} that differ clearly: different lever sets and different weight focus. Temperature 0.8. cache_policy "use" with a sample_nonce = run id (fresh per run).
   - Validate each spec with StrategySpec. Invalid specs are stored with is_valid false and dropped.
   - Diversity check: two specs are near duplicates if they have the same lever set and the L1 distance of their normalised weights < 0.15. Keep the first, mark the rest is_duplicate.
   - Solve each valid spec with the solver (different seed per spec). Check each plan with check_plan.
   - Round 2 (refine): send the digest, the specs and a compact score table (name, expected gain, p_hit after, moves, new sessions, fairness gap, valid). Ask for {"keep": [names], "replace": [new specs]} with keep + replace <= 5 and a one-sentence reason for each replacement. Solve the replacements. Stop after round 2.
   - Fallbacks: if the LLM is unavailable in round 1, use 5 built-in template specs (source "fallback"); if round 2 fails, keep round 1 results. Always also run the greedy baseline once per run (source "greedy").
   - Store everything: planner_runs row, strategy_specs (round, index, spec, valid, duplicate, source), plans (actions, valid, violations, scores, solver stats). Store a trace in planner_runs details: per round the LLM call id, tokens, specs kept or replaced and why.
   - Audit rows: planner_run_started, strategies_generated, plans_solved, strategies_refined, planner_run_finished (actor "agent" for LLM steps, "system" otherwise).

3. Running it
   - POST /api/planner/runs {alert_id} starts a background run (FastAPI BackgroundTasks or a thread with its own DB session). Alert goes to "planning". Block sim advance (409) while a run is active.
   - GET /api/planner/runs/{id} returns status, progress (round, specs solved), specs, plans and scores.
   - On finish, the alert goes to "plans_ready" if at least 1 valid plan, else "no_valid_plans" with the reason.
   - GET /api/planner/metrics: valid spec rate, duplicate rate, refine replacement rate, average tokens and latency per run, valid plan rate (should be 100%), solver vs checker disagreements.

4. Frontend
   - Alert detail page with a "Generate plans" button, live progress (poll every 2 seconds), then a list of strategies grouped by round with their rationale, lever chips, weight bars, and the resulting plan scores. Mark refined replacements clearly. Ranking and approval come in Phase 9; for now show all valid plans.

5. Scripts
   - python -m scripts.strategist_smoke --alerts 2: runs the full agent against the real LLM on a copy of the database (smoke.db), prints tokens, latency, specs, diversity, plan scores. Writes docs/strategist_report.md.

Tests (FakeLLMClient only):
- Happy path: 5 specs, 5 plans, round 2 replaces 2, final counts correct.
- Invalid spec dropped, near duplicate flagged.
- LLM unavailable uses fallback specs and still produces plans.
- Round 2 failure keeps round 1 plans.
- The prompt sent to the fake client contains no names, ids or nationality (assert on the recorded requests).
- Every stored plan passes check_plan.

Done when:
- One click on an open alert produces up to 5 valid plans plus the greedy plan, with 1 or 2 LLM calls and tokens shown.
- strategist_smoke works on Groq. Tokens per run are under about 7,000.
- Tests pass. docs/phase_07_report.md written, CLAUDE.md status updated.
```

---

## Phase 8: Disruption parser

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 8: DISRUPTION PARSER

Goal: a trainer types a problem in plain English, the LLM turns it into a structured event, code matches names to real records, and the schedule and forecast update.

1. Schema (app/llm/schemas.py): ParsedDisruption
   - events: list (1 to 3) of {event_type [trainer_absent, room_closed, session_cancelled, driver_absent, other], trainer_name, room_name, course_name, driver_name, start_date, end_date, time_of_day [morning, afternoon, evening, all_day], confidence 0 to 1, note}
   - Dates as YYYY-MM-DD. The prompt gives today's simulated date and weekday so the model can resolve "next Tuesday" and "till the 20th".

2. Parser (app/llm/disruption_parser.py), prompt disruption_parser_v1.txt
   - Few-shot prompt with 4 examples (not taken from the test set).
   - Temperature 0, cache on.
   - If the LLM is unavailable, return status "failed" and ask the trainer to use the structured form instead (the Disruptions page has a manual form too).

3. Resolver (app/services/resolver.py)
   - Match names with rapidfuzz (WRatio, with first-name matching for people). Score >= 90 and a clear winner (10+ points ahead) = resolved. 70 to 90, or ties = needs_confirmation with the top 3 candidates. Below 70 = unresolved.
   - Find affected sessions (trainer's sessions in the date range, room's sessions, the named session) and affected bookings.
   - Output a resolution: matched records, affected sessions with their bookings count, and what will happen if applied.

4. Apply (app/services/disruptions.py)
   - On confirm: cancel affected sessions and their enrollments (or for driver_absent, add an absence and cancel that driver's bookings in range), write audit rows (actor "trainer"), then call recompute_course for every affected course so alerts update.
   - Simulator-generated disruptions reuse the same apply function.

5. API and UI
   - POST /api/disruptions/parse {text} returns the parsed events and resolutions, stores a disruption_events row (status parsed or needs_confirmation).
   - POST /api/disruptions/{id}/confirm {choices} applies it. POST /api/disruptions/{id}/reject.
   - POST /api/disruptions/manual for the structured form.
   - GET /api/disruptions with filters.
   - Disruptions page: a text box ("Describe what happened"), the parsed result as readable cards ("Trainer: Ahmed Khan, off 12 Jan to 16 Jan, 4 sessions affected, 37 bookings"), candidate pickers when confirmation is needed, Confirm and Reject buttons, and a history list. A small "Manual form" tab.

6. Evaluation
   - python -m scripts.parser_eval runs the 60 labelled messages from data/generated/disruption_messages.json through parser + resolver (against the seeded data and the stored "today" for each message). Metrics: event type accuracy, date accuracy, entity match accuracy (resolved to the right record), needs_confirmation rate, wrong auto-resolve rate (the dangerous one, target 0), tokens and latency. Separate numbers for the 10 hard messages. Write docs/parser_eval.md with a table and 5 example failures.

Tests (FakeLLMClient):
- Clean match resolves; close names give needs_confirmation; unknown name is unresolved.
- Apply cancels the right sessions and bookings and triggers recompute.
- Two events in one message both handled.
- Rejected event changes nothing.

Done when:
- Typing "Ahmed is off sick from next Sunday to Wednesday" on the Disruptions page shows the right trainer, the affected sessions, and after confirming, the calendar and alerts update.
- parser_eval: at least 90% entity accuracy and 0 wrong auto-resolves.
- Tests pass. docs/phase_08_report.md written, CLAUDE.md status updated.
```

---

## Phase 9: Ranking, explainer and alerts inbox

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 9: PARETO RANKING, EXPLAINER, ALERTS INBOX, APPROVE / REJECT

1. Pareto ranking (app/services/ranking.py)
   - Objectives per valid plan: expected_gain (max), p_hit_after (max), n_changes = moves + enrolls (min), trainer_hours (min), fairness_gap (min).
   - Drop exact duplicates (same plan_hash) and plans with zero gain.
   - Non-dominated set. Pick up to 3: best p_hit_after (tag "Highest chance of hitting target"), fewest changes among plans with p_hit_after >= 0.5 if any (tag "Fewest changes"), lowest fairness_gap (tag "Fairest"). If one plan wins two tags, fill the slot with the next best non-dominated plan by p_hit. Include the greedy plan only if it is non-dominated.
   - Store is_pareto, rank, tag on plans. Mark others "superseded".

2. Explainer (app/llm/explainer.py), prompt explainer_v1.txt
   - Fact sheet (code): course, target, attended, forecast, p_hit before, shortfall type, reasons, and for each top plan: tag, expected gain, p_hit after, moves, enrolls, new sessions with dates and trainer names, fairness gap.
   - Output schema: {title (max 80 chars), summary (max 300 chars), bullets (max 4), plans: [{plan_rank, headline (max 90 chars), tradeoff (max 140 chars)}]}.
   - Grounding check (code): every number in the text must match a fact sheet number (allow rounding and % formatting), every person name must be in the fact sheet, every plan_rank must exist. Fail = one retry with the list of problems, then a deterministic template.
   - Store the message in alert details with source (llm or template), grounding result and llm call id.

3. Approve and reject (app/services/decisions.py)
   - POST /api/alerts/{id}/plans/{plan_id}/approve: re-run check_plan against the current data. If it now fails, return 409 with the violations and mark the plan superseded. If it passes, apply all actions in one transaction (create sessions with source "plan", enroll, move), mark the plan approved, others superseded, alert approved, queue calendar_outbox rows, write audit rows (actor "trainer"), recompute the course forecast.
   - POST /api/alerts/{id}/plans/{plan_id}/reject {reason}, and POST /api/alerts/{id}/reject_all {reason}.
   - Undo is not required.

4. Wire it into the pipeline: when a planner run finishes, rank, then explain, then set the alert to plans_ready.

5. Frontend: Alerts inbox
   - List view: open and plans_ready alerts first, risk badges, course, shortfall type, age.
   - Detail view: the LLM message (title, summary, bullets) with a small "AI-written, checked against data" label or "Template" label, then up to 3 plan cards side by side: tag, headline, trade-off, key numbers (gain, chance of hitting target before and after, changes, new sessions, fairness), an expandable list of actions in plain English ("Book Ravi Kumar into First Aid, Tue 13 Jan 14:00"), Approve and Reject buttons with a confirm dialog.
   - A "How these were made" collapsible section: strategies by round with rationale, and token use.

Tests:
- Pareto selection on hand-made score sets including ties and one plan winning two tags.
- Grounding check catches a wrong number and an unknown name; template used after a second failure.
- Approve applies changes in one transaction; a plan made stale by a later change is refused with 409.
- End-to-end with FakeLLMClient: alert -> run -> ranked plans -> message -> approve -> forecast improves.

Done when:
- In the UI you can go from an open alert to an approved plan, and the calendar and dashboard reflect it.
- Tests pass. docs/phase_09_report.md written, CLAUDE.md status updated.
```

---

## Phase 10: Driver reminders

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 10: PERSONALISED DRIVER REMINDERS (GENERATIVE + MEASURED)

Goal: for drivers likely to miss an upcoming session, the LLM writes a short personal reminder. The simulator models a small effect so we can measure it with a control group.

1. Selection (app/services/reminders.py)
   - Every simulated Saturday, for bookings in the next 7 days with predicted show-up < 0.75, create reminder candidates.
   - Randomly assign half to "treatment" and half to "control" (seeded). Only treatment gets a message. Store both groups in the reminders table.

2. Writer (app/llm/reminders.py), prompt reminders_v1.txt
   - Inputs per driver: first name, course name, session day, date, time, room and depot name, shift (to mention rest if they are coming off a night shift), and one generated absence-reason category the driver had before if any. No nationality.
   - Batch up to 10 drivers per LLM call. Output {"messages":[{"key": <index>, "text": max 60 words}]}. Use an index key you assign, not database ids.
   - Grounding: course, date and time in the text must match the inputs exactly. Failures use a template.
   - Tone rules in the prompt: friendly, short, no pressure or threats, no mention of performance reviews.

3. Simulator effect
   - Implement the Phase 2 hook: treatment drivers get +REMINDER_EFFECT (default 0.08, in rules.py) on show-up probability for that session. Document clearly in the report that this effect is a simulation assumption, not a measured real-world effect.

4. Measurement
   - GET /api/reminders/summary: count per group, show-up rate per group, difference with a 95% confidence interval (two-proportion z interval).
   - Reminders page: table of recent reminders with message text, group, outcome; the summary at the top.

5. Tests: grounding catches a wrong time; control group never gets a message; the hook changes show-up only for treatment; batch keys map back correctly.

Done when:
- After simulating 8 weeks, the Reminders page shows messages and a measured show-up difference close to the configured effect.
- Tokens per weekly batch are logged and small.
- Tests pass. docs/phase_10_report.md written, CLAUDE.md status updated.
```

---

## Phase 11: Calendar sync and live updates

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 11: GOOGLE CALENDAR SYNC AND LIVE UPDATES

1. Calendar sync (app/services/calendar_sync.py)
   - Service account auth from GOOGLE_SERVICE_ACCOUNT_FILE, calendar GOOGLE_CALENDAR_ID. The calendar is shared with the service account email.
   - Process calendar_outbox: create (store google_event_id on the session), update (time, room, attendee count in the description), delete (on cancel). Event title "<Course> with <Trainer>", location = room and depot, description = booked count and a line "Created by Training Optimiser".
   - Retries with backoff, max 5 attempts, then failed with the error. Idempotent: never create a second event for the same session.
   - Only sessions created or changed by approved plans and manual edits after Phase 11 go into the outbox (not the whole seeded year). Add a script to push the next 2 weeks of sessions for a demo.
   - When CALENDAR_SYNC_ENABLED=false or credentials are missing, run in dry-run mode: mark rows done with a "dry_run" note and log what would have been sent.
   - Process the outbox after every approval and every sim advance, plus POST /api/calendar/sync to run it on demand. GET /api/calendar/outbox for status.

2. Live updates (app/live/bus.py)
   - In-process event bus with Server-Sent Events: GET /api/live/stream.
   - Publish after commit (never before) for: sim_advanced, alert_changed, planner_progress, plan_approved, disruption_applied, reminders_created, calendar_synced.
   - Frontend hook useLiveUpdates() opens one EventSource, and on each event invalidates the matching TanStack Query keys. Show a small "Live" indicator in the top bar and a toast for alert_changed and plan_approved.
   - Remove the 2-second polling from Phase 7 and use planner_progress events instead (keep polling only as a fallback if the stream drops).

3. Autoplay on the Simulation page: "Play" advances one day every N seconds (1, 3, 5) until paused, so the dashboard visibly updates during a demo.

4. Tests: outbox idempotency with a fake Google client; retry then failure; dry-run mode; events published only after commit; SSE endpoint streams a published event.

Done when:
- Approving a plan creates events in the sandbox Google Calendar (or logs dry-run events without credentials).
- With two browser tabs open, advancing the clock in one updates the other without a reload.
- Tests pass. docs/phase_11_report.md written, CLAUDE.md status updated.
```

---

## Phase 12: Responsible AI

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 12: RESPONSIBLE AI LAYER

1. Fairness (app/services/fairness.py)
   - For every approved and every proposed plan, burden per driver = moves + new enrolments in sessions outside their preferred time (morning for night shift) + bookings on their rest day.
   - Burden distribution by shift, depot and nationality: share of burden vs share of the eligible pool, disparity ratio per group (burden share / pool share), and a flag when any group's ratio > 1.25.
   - Nationality is used only here, in code, never in prompts. Add a test that scans every stored prompt preview and every prompt template for nationality values.
   - GET /api/fairness/summary?scope=approved|proposed&from&to.
   - Fairness page: bar chart of disparity ratio per group with the 1.25 line, a table, and a note that the solver caps group share through max_group_share.

2. Hallucination and quality metrics (GET /api/responsible-ai/metrics)
   - Strategist: spec schema validity rate, duplicate rate, refine replacement rate.
   - Solver vs checker: plans where solver said valid but checker disagreed (target 0).
   - Parser: from parser_eval, plus live: needs_confirmation rate, trainer rejections of parsed events.
   - Explainer and reminders: grounding pass rate first try, retry rate, template fallback rate.
   - Prompt leakage check: count of prompts with ids, names (where not allowed) or nationality (target 0).
   - LLM reliability: calls by provider, fallback rate, cache hit rate, tokens per alert.

3. Audit log page
   - Filterable table (actor, action, entity, date range), expandable details JSON shown as readable key-value pairs, link to the entity. Export as CSV.
   - Every planner run can be opened as a timeline: alert opened, digest, LLM round 1 (tokens), specs, solver results, round 2, ranking, explanation, decision.

4. Optional reviewer agent (app/llm/reviewer.py), behind REVIEWER_ENABLED=false by default
   - After ranking, the reviewer gets the fact sheet plus the fairness numbers of the top 3 plans and returns {"flags":[{"plan_rank", "issue", "severity": low|medium|high}], "send_back": bool, "note"}. If send_back is true and a refine round is still allowed, the strategist gets the note as extra input for its round 2. Record whether the reviewer changed the outcome.

5. Responsible AI page: one screen summarising the metrics above with green, amber, red status against targets, and links to details.

6. Docs: docs/responsible_ai.md covering what is measured, how, current numbers, known limits (simulated reminder effect, synthetic data, small eval set), and why the LLM never sees ids or nationality.

Tests: fairness math on hand-made data, leakage scan, metrics endpoint shape, reviewer with FakeLLMClient (send_back true and false).

Done when:
- Fairness, Audit and Responsible AI pages work with real numbers after simulating a few months and approving some plans.
- Tests pass. docs/phase_12_report.md written, CLAUDE.md status updated.
```

---

## Phase 13: Evaluation, polish and deploy

```text
Read CLAUDE.md fully first. Use plan mode: show me your plan, wait for my approval, then build. Work in small commits. Use PowerShell commands. If anything is unclear, ask before coding.

PHASE 13: EVALUATION, POLISH, DEPLOY

1. Full-year evaluation (scripts/full_year_eval.py)
   - For seeds 42, 1, 2, 3, 4, run the whole year 4 times each on separate database files:
     a) no replanning (alerts open, nothing approved)
     b) greedy planner, auto-approve the greedy plan for every alert
     c) v2 pipeline, auto-approve the rank 1 plan
     d) v2 pipeline with reminders on
   - Use LLM_DEMO_MODE and cache so repeat runs are cheap. Record tokens.
   - Metrics per run: courses hitting target, total completions vs target, number of alerts, average days from alert to approval, plan validity, tokens per alert, latency per alert, fairness max disparity ratio, reminder effect.
   - Write docs/evaluation.md with tables (mean and range across seeds), a chart image of completions vs target per course for one seed, and an honest "Limitations" section.
   - If I have the v1 numbers (tokens per alert about 65,000, 44.4% valid plans), add them as a comparison row and label them as from the old version.

2. Polish
   - Empty, loading and error states on every page. Consistent wording. Keyboard focus and contrast checks on main pages.
   - A guided demo path on the Dashboard: "1. Advance 20 weeks, 2. Open an alert, 3. Generate plans, 4. Approve, 5. See the calendar", each step a link.
   - Seed a demo database script: python -m scripts.make_demo_db that seeds, runs 20 weeks, and pre-generates one run per alert with cached LLM responses.

3. Deploy (ask me to confirm the hosting choice before doing this part; default plan below)
   - Backend on Render (web service, Python), Postgres on Neon free tier via DATABASE_URL, frontend on Vercel with VITE_API_URL.
   - Make the app Postgres-safe (JSON columns, datetime handling), run create_all and seed on first deploy with a one-off command.
   - CORS from the Vercel domain. Environment variables documented in docs/deploy.md. Never commit secrets.
   - Health check path /api/health.

4. Final docs
   - Update README.md: mark phases Done, add real metrics from docs/evaluation.md, screenshots of Dashboard, Alerts inbox, Disruptions, Fairness (save under docs/images/), the hosted link.
   - docs/demo_script.md: a 5-minute demo walkthrough with what to click and what to say.

Done when:
- docs/evaluation.md has real numbers across 5 seeds.
- The hosted app works end to end with the demo database.
- README and CLAUDE.md are up to date. All tests pass.
```

---

## After each phase, check yourself

- [ ] All tests pass (`pytest -q`, and `npm run build` for frontend changes)
- [ ] The "Done when" list is fully ticked
- [ ] `docs/phase_XX_report.md` exists
- [ ] CLAUDE.md status table updated
- [ ] Changes committed and pushed
