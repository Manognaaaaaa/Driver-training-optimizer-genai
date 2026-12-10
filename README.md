# Training Optimiser (v2)

Training Optimiser is a mini ERP web app for a driver training department.
- It tracks yearly training targets per course against actual completions.
- It forecasts which courses will miss their target.
- It uses generative AI and an optimisation solver to propose schedule fixes.
- A trainer approves a plan, which is synced to Google Calendar.
- The app updates live as a simulated clock moves through the year.

This is a Generative AI course project for Topic 5, "Dynamic Training Efficiency & Smart Calendar Optimiser". **All 14 phases are built** (see the roadmap below).

**Hosted demo:** link coming soon (Render + Neon + Vercel, see [docs/deploy.md](docs/deploy.md)). The backend runs on Render's free tier, so the first request after a quiet spell can take up to a minute.

## Screenshots

The main loop for a training manager, from a course falling behind to the change on the schedule:

| 1. Home: what needs you now | 2. A problem: three options to compare |
|---|---|
| ![Home](docs/images/ui_after/home.png) | ![A problem with three options](docs/images/ui_after/problem.png) |
| **3. After choosing: what changed** | **4. Report a problem in your own words** |
| ![After choosing an option](docs/images/ui_after/problem_approved.png) | ![Report a problem](docs/images/ui_after/report_problem.png) |
| **People and rooms: add a driver** | **AI checks: a plain scorecard** |
| ![Add a driver](docs/images/ui_after/people_add.png) | ![AI checks](docs/images/ui_after/ai_checks.png) |

Every page before and after the redesign for managers, with the jargon and accessibility results: [docs/ui_redesign_report.md](docs/ui_redesign_report.md).

Every page, before and after the first UI pass: [docs/ui_audit_pass1.md](docs/ui_audit_pass1.md). Audit for the redesign for managers: [docs/ui_audit.md](docs/ui_audit.md).

## Using the app

This part is for the people who run the training: managers and trainers. No technical knowledge is needed.

### The menu

**Today**
- **Home**: one page that tells you if the year is going well, which courses are behind and what needs you right now.
- **Action needed**: every course problem the app has spotted, each with a few options to fix it, waiting for you to choose.
- **Report a problem**: tell the app in your own words that something has changed, for example "Ahmed is sick next Tuesday", and it works out which sessions are affected.

**Plan**
- **Schedule**: the training calendar, week by week, coloured by course, with how full each session is.
- **Courses**: each course's progress against this year's target, what it is expected to reach by 31 December, and why it is ahead or behind.
- **People and rooms**: the lists of drivers, trainers, rooms, courses and sessions, where you add or change anyone or anything.
- **Reminders**: the friendly messages sent to drivers who might miss a session, and whether they help more drivers turn up.

**Trust**
- **AI checks**: a simple scorecard showing whether the AI keeps to the booking rules and keeps personal details private, and whether its suggestions share the extra work fairly.
- **Activity history**: a diary of everything that happened, and who did it: you, the AI, the app or the demo clock.
- **AI usage**: behind-the-scenes figures on the AI services; this page is for the technical team, and you can ignore it.

**Demo**
- **Demo controls**: move the demo year forward to watch training happen, problems appear and the AI respond.

### How a problem gets fixed

1. **A course falls behind.** As the weeks go by, the app checks each course. If a course is not expected to reach its target by 31 December, it opens a problem. A problem you report yourself (a sick trainer, a closed room) can open one too.
2. **You see it.** The course turns to "Behind" on Home, and the problem appears under "Needs your attention" on Home and in **Action needed**.
3. **You compare the options and choose one.** Open the problem. The AI suggests up to three options, each with the chance of reaching the target, what it changes and whether it shares the extra load fairly. Click **See every change** to check the details, then **Use this option** on the one you want.
4. **The schedule updates.** The sessions and bookings change on the **Schedule**, and the same changes go to the Google Calendar.
5. **It is written down.** The change, and who chose it, appears in **Activity history**.

**Nothing changes until a person chooses.** The AI only suggests; it never changes the schedule by itself. If you do not like any option, click **Not this one**, or **Make new options** for fresh ones.

### Moving the demo year

The app runs on a made-up year, 2026, so you can see a whole year of training in a few minutes. Open **Demo controls** and:
- press **Play** to let the days run by themselves (choose Slow, Normal or Fast), and **Pause** to stop;
- or step forward with **Next day**, **Next week** or **Jump 4 weeks**;
- **Start over** takes the year back to 1 January (it asks first).

Every page updates as the date moves, so new problems can appear on Home while you watch.

## Results

From [docs/evaluation.md](docs/evaluation.md): a full simulated year, 5 seeds, each variant on its own database. The table shows the mean over seeds.

| Variant | Courses on target (of 6) | Completions / target | Valid plans | Seconds per alert | Tokens per alert |
|---|---|---|---|---|---|
| a) No replanning | 3.2 | 100.3% | - | - | - |
| b) Greedy, auto-approve | 3.0 | 104.6% | 100% | 0.7 | - |
| c) v2 pipeline, approve rank 1 | **4.0** | **108.2%** | 100% | 10.0 | pending |
| d) v2 pipeline + reminders | **4.2** | **109.3%** | 100% | 8.6 | pending |
| *v1, old version (reported, not rerun)* | - | - | *44.4%* | - | *about 65,000* |

Runs c and d above used the rule-based fallback strategies and template messages, because no LLM key was available when they first ran. The reruns with Groq are in progress, and tokens per alert will be filled in from them.

- **Fuel Efficiency** misses its target in every seed without replanning and with greedy. With the v2 pipeline it hits it in 4 of 5 seeds.
- **Reminders** raised show-up by 6.1 points on average against a random control group (the simulator assumes 8).
- **Plan validity** was 100% (v1: 44.4%). The solver and the independent checker never disagreed (0 refused plans).
- **Prompt leakage** was 0: no ids, employee codes, names or nationality in any stored prompt. See [docs/responsible_ai.md](docs/responsible_ai.md).
- **Parser accuracy** on the 70-message labelled set was 100% entity match and 0 wrong auto-resolves. See [docs/parser_eval.md](docs/parser_eval.md).
- **One course is never met in any variant.** First Aid stays behind because an approved alert stays locked, so a course gets one plan per alert. This is a design limit explained in the evaluation's Limitations.

## Core idea

The LLM decides what kind of plan to try and writes everything a person reads. Plain code (an OR-Tools CP-SAT solver plus a constraint checker) decides exactly which driver goes to which session, so every plan follows the rules. The LLM never sees or writes driver or session IDs, so it cannot invent people or slots.

## Why this design

An earlier version used a tool-calling LLM agent that built each plan step by step. It had three problems:

| Problem in the earlier version | Measured value |
|---|---|
| Token use | About 21,600 tokens per plan, about 65,000 per alert |
| Plan validity | Only 44% of its plans were valid |
| Speed | Too slow on a local model |

This version changes two things:

- LLM use is cut to a few short JSON calls per alert. The target was about 4,500 to 7,000 tokens per alert.
- Plans are valid by construction, because the solver builds them and the constraint checker re-checks them.

## Architecture

### Architecture diagram

```mermaid
flowchart TB
    subgraph FE["Frontend (React)"]
        DASH["Dashboard"]
        MASTER["Master data pages"]
        CALVIEW["Calendar view"]
        INBOX["Alerts inbox"]
        DISPAGE["Disruptions page"]
        FAIRPAGE["Fairness and audit pages"]
    end

    subgraph BE["Backend (FastAPI)"]
        subgraph DATA["Data and tracking (code)"]
            SIM["Simulator and clock"]
            TRACK["Tracking and forecast"]
            ALERT["Alert manager"]
        end
        subgraph PLAN["Planning (LLM + code)"]
            PARSER["Disruption parser (LLM)"]
            DIGEST["Impact digest (code)"]
            STRAT["Strategist agent (LLM)"]
            SOLVER["CP-SAT solver (code)"]
            CHECK["Constraint checker (code)"]
            RANK["Pareto ranking (code)"]
            EXPLAIN["Explainer (LLM)"]
            REMIND["Driver reminders (LLM)"]
        end
        subgraph PLATFORM["Platform services (code)"]
            ROUTER["LLM router and cache"]
            CALSYNC["Calendar sync"]
            AUDIT["Audit and fairness"]
        end
    end

    subgraph EXT["Storage and external services"]
        DB["Database (SQLite / Postgres)"]
        LLMP["LLM providers (Groq, Gemini, Ollama)"]
        GCAL["Google Calendar"]
    end

    FE -->|"REST API + live updates"| BE

    SIM --> TRACK --> ALERT
    PARSER --> ALERT
    ALERT --> DIGEST --> STRAT
    STRAT --> SOLVER
    SOLVER -.->|"plan scores (max 2 rounds)"| STRAT
    SOLVER --> CHECK --> RANK --> EXPLAIN --> INBOX
    ALERT --> REMIND
    INBOX -->|"approve"| CALSYNC --> GCAL

    PARSER --> ROUTER
    STRAT --> ROUTER
    EXPLAIN --> ROUTER
    REMIND --> ROUTER
    ROUTER --> LLMP

    BE --> DB
    PLAN -.-> AUDIT

    classDef llm fill:#e9d5ff,stroke:#7e22ce,color:#3b0764
    classDef code fill:#e5e7eb,stroke:#6b7280,color:#111827
    classDef ext fill:#99f6e4,stroke:#0f766e,color:#042f2e

    class PARSER,STRAT,EXPLAIN,REMIND llm
    class DASH,MASTER,CALVIEW,INBOX,DISPAGE,FAIRPAGE,SIM,TRACK,ALERT,DIGEST,SOLVER,CHECK,RANK,ROUTER,CALSYNC,AUDIT code
    class DB,LLMP,GCAL ext
```

Purple = uses the LLM, grey = plain code, teal = storage and outside services.

### Component table

All locations are inside `backend/`.

| Component | Type | What it does | Location |
|---|---|---|---|
| Simulator and clock | code | Moves a simulated clock through the year. Generates attendance and random disruptions. | `app/simulator/` |
| Tracking and forecast | code | Compares targets with actual completions. Computes show-up rates and a year-end forecast for each course. | `app/services/tracking.py` |
| Alert manager | code | Opens an alert when a course will likely miss its target or when a disruption happens. | `app/services/alerts.py` |
| Disruption parser | LLM | Turns a typed disruption message into structured JSON. Code then matches names to real records. | `app/llm/disruption_parser.py` |
| Impact digest | code | Writes a short summary of the alert with counts only, no names or IDs. | `app/services/impact_digest.py` |
| Strategist agent | LLM | Returns 5 different strategy specs. Keeps or replaces weak ones after seeing solver scores. | `app/llm/strategist.py` |
| CP-SAT solver | code | Turns each strategy into an exact plan that follows every hard rule. | `app/solver/cp_model.py` |
| Constraint checker | code | Re-checks every plan independently of the solver. Returns violation codes. | `app/services/constraints.py` |
| Pareto ranking | code | Keeps up to 3 plans that no other plan beats on every score. Adds a trade-off tag to each. | `app/services/ranking.py` |
| Explainer | LLM | Writes the alert message and plan summaries. Code checks every number and name against real data. | `app/llm/explainer.py` |
| Driver reminders | LLM | Writes a personal reminder for each driver at risk of not showing up. | `app/llm/reminders.py` |
| LLM router and cache | code | Tries LLM providers in order. Caches responses and logs every call. | `app/llm/router.py` + `app/llm/cache.py` |
| Calendar sync | code | Pushes approved plan changes to Google Calendar. | `app/services/calendar_sync.py` |
| Audit and fairness | code | Logs every planning step and human decision. Computes fairness figures. | `app/services/audit.py` |

### Data model summary

| Table | What it stores |
|---|---|
| `drivers` | Driver profiles, including shift, depot and nationality |
| `trainers` | Trainers and the courses they can teach |
| `courses` | Training courses |
| `training_targets` | Yearly completion target for each course |
| `sessions` | Scheduled training sessions with trainer, date and capacity |
| `enrollments` | Which driver is booked on which session |
| `attendance` | Whether an enrolled driver showed up and completed the session |
| `alerts` | Open and closed alerts with their shortfall type |
| `disruption_events` | Disruptions from the simulator or typed by a trainer |
| `planner_runs` | One record for each planning run on an alert |
| `strategy_specs` | Strategies returned by the strategist agent |
| `plans` | Plans built by the solver, with scores and approval status |
| `llm_calls` | Every LLM call with provider, model, tokens and latency |
| `llm_cache` | Cached LLM responses, keyed by a hash |
| `audit_log` | Every strategy, solver run and human decision |

## Pipeline

1. **Detect (code).** The weekly forecast opens an alert when a course will likely miss its target. There are three shortfall types: capacity gap, attendance gap and pool gap. Disruptions also trigger alerts. They can be random ones from the simulator, or ones a trainer types.
2. **Disruption parser (LLM).** Turns a typed message like "Trainer Ahmed is off sick next week" into structured JSON. Code matches names to real records with rapidfuzz. Unsure matches ask the trainer to confirm.
3. **Impact digest (code).** Writes a short summary of the alert with counts only, no names or IDs.
4. **Strategist agent (LLM, the main generative part).** One call returns 5 different strategy specs (levers, priority, weights, caps, rationale). They are sampled at a higher temperature for diversity. The solver is the agent's tool. After seeing a score table of the resulting plans, the agent keeps or replaces weak strategies. The maximum is 2 rounds.
5. **Solver (code, OR-Tools CP-SAT).** Turns each strategy into an exact plan (enroll, move, add session) that follows every hard rule. There is a short time limit per strategy.
6. **Constraint checker (code).** Independently re-checks every plan. Any disagreement with the solver is logged as a bug.
7. **Pareto ranking (code).** Keeps up to 3 plans that no other plan beats on every score. Each plan gets a trade-off tag: "fewest changes", "highest chance of hitting target" or "fairest".
8. **Explainer (LLM).** Writes the alert message and plan summaries. Every number and name is checked against real data. A template is used if the check fails.
9. **Approve (human).** The trainer approves or rejects. Approved plans are re-checked, applied and synced to Google Calendar.

Also: **Driver reminders (LLM)** writes a personal reminder for each driver at risk of not showing up. The simulator raises show-up for reminded drivers, so the effect can be measured.

```mermaid
flowchart LR
    SIM["Simulator and clock"] --> TRACK["Tracking and forecast"]
    TRACK --> ALERT["Alert manager"]
    DISPAGE["Disruptions page"] -->|"typed message"| PARSER["Disruption parser (LLM)"]
    PARSER --> ALERT
    ALERT --> DIGEST["Impact digest (code)"]
    DIGEST --> STRAT["Strategist agent (LLM)"]
    STRAT --> SOLVER["CP-SAT solver (code)"]
    SOLVER -.->|"plan scores (max 2 rounds)"| STRAT
    SOLVER --> CHECK["Constraint checker (code)"]
    CHECK --> RANK["Pareto ranking (code)"]
    RANK --> EXPLAIN["Explainer (LLM)"]
    EXPLAIN --> INBOX["Alerts inbox"]
    INBOX -->|"approve"| CALSYNC["Calendar sync"]
    CALSYNC --> GCAL["Google Calendar"]
    ALERT --> REMIND["Driver reminders (LLM)"]

    classDef llm fill:#e9d5ff,stroke:#7e22ce,color:#3b0764
    classDef code fill:#e5e7eb,stroke:#6b7280,color:#111827
    classDef ext fill:#99f6e4,stroke:#0f766e,color:#042f2e

    class PARSER,STRAT,EXPLAIN,REMIND llm
    class SIM,TRACK,ALERT,DISPAGE,DIGEST,SOLVER,CHECK,RANK,INBOX,CALSYNC code
    class GCAL ext
```

Purple = uses the LLM, grey = plain code, teal = storage and outside services.

## GenAI components

| Component | What the LLM generates | Model |
|---|---|---|
| Synthetic data | Driver profiles, absence reasons, trainer disruption messages, and a 60-sentence labelled test set for the parser | `openai/gpt-oss-120b` on Groq, one-time run, cached |
| Strategist agent | 5 diverse strategies, refined from solver scores | `openai/gpt-oss-120b` on Groq |
| Disruption parser | Structured events from text | `openai/gpt-oss-20b` on Groq |
| Explainer | Alert messages and plan summaries | `openai/gpt-oss-20b` on Groq |
| Driver reminders | Personal reminder messages | `openai/gpt-oss-20b` on Groq |
| Reviewer agent (optional) | Fairness and risk review of the top 3 plans | `openai/gpt-oss-20b` on Groq |

The LLM generates the data, the strategies and every message a person reads. Code makes sure every plan follows the rules.

## LLM setup

One router (`app/llm/router.py`) is the only way any module reaches an LLM. It tries providers in `PROVIDER_ORDER`:

1. Groq
2. Gemini (OpenAI-compatible endpoint)
3. Ollama, local
4. Built-in rule-based strategies and templates, so the app never blocks

**How each call is handled:**
- **JSON mode:** every call uses it, and every reply is validated against a pydantic schema.
- **Cache:** responses are cached by a hash of the task, prompt version, model, messages, temperature and nonce. Demo mode (`LLM_DEMO_MODE=true`) replays the cache first, so the hosted demo costs very few tokens.
- **Limits:** a token budget per provider and model respects Groq's per-minute and per-day limits.
- **Logging:** every call is logged with tokens, latency and status. See the LLM usage page.
- **Prompts:** versioned files in `app/llm/prompts/<task>_v<N>.txt`.

## Responsible AI

The rules that never bend are in [CLAUDE.md](CLAUDE.md). How each one is measured is in [docs/responsible_ai.md](docs/responsible_ai.md).

- **No hallucinated people or slots.** The LLM never sees or outputs database ids. Code maps names to records. A leakage scan checks every stored prompt.
- **Valid by construction.** The solver builds every plan, and `check_plan` re-checks it before it is stored and again before it is applied.
- **Fairness.**
  - The solver caps any shift's or depot's share of changes.
  - The Fairness page compares each group's share of the burden with its share of the drivers who need the course, by shift, depot and nationality.
  - Nationality is never sent to any LLM.
- **Human in the loop.** No plan changes the schedule until a trainer approves it.
- **Audit.** Every LLM call, strategy, solver run, decision and data change is logged. The Audit log page has filters, CSV export and a step-by-step timeline per planner run.
- **Optional reviewer agent** (`REVIEWER_ENABLED`). It checks the top 3 plans for fairness and sense before the trainer sees them.

## Tech stack

| Area | Tools |
|---|---|
| Backend | Python 3.12+ (tested on 3.13), FastAPI, SQLAlchemy 2.0, pydantic v2, pydantic-settings |
| Optimisation | Google OR-Tools CP-SAT |
| Name matching | rapidfuzz |
| Frontend | React 18, Vite, TypeScript, Tailwind CSS, TanStack Query, Recharts, FullCalendar |
| Live updates | Server-sent events (`/api/live/stream`) |
| Database | SQLite in development, Postgres (Neon) when deployed |
| LLM providers | Groq, Google Gemini, Ollama |
| Calendar | Google Calendar API with a service account (dry run without one) |
| Tests | pytest with a fake LLM client (no network), Vitest |
| Hosting | Render (backend), Neon (Postgres), Vercel (frontend) |

## Folder structure

```text
backend/
  app/
    main.py, config.py, database.py
    models/        SQLAlchemy tables
    schemas/       pydantic request and response models, the Plan schema
    routers/       one file per resource, all under /api
    services/      tracking, forecasting, alerts, constraints, impact digest, ranking, resolver,
                   decisions, calendar outbox and sync, reminders, fairness, responsible AI, audit views
    solver/        CP-SAT model, greedy baseline, candidates, show-up model
    llm/           router, cache, providers, fake client, schemas, strategist, disruption parser,
                   explainer, reminders, reviewer, prompts/
    simulator/     rules, seed, engine, clock, scenarios
    live/          event bus for server-sent events
  scripts/         full_year_eval, make_demo_db, parser_eval, solver_eval, smoke tests
  tests/
frontend/src/      pages/, components/, lib/, hooks/
docs/              phase reports, evaluation, responsible AI, deploy guide, demo script
render.yaml        Render blueprint for the backend
```

## Getting started

These are Windows PowerShell commands. You need Python 3.12 or newer (`py -3.12`) and Node.js 20 or newer.

**Backend:**

```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env          # then add GROQ_API_KEY (optional: without it the app uses rule-based strategies and templates)
python -m scripts.make_demo_db       # seed 42, 20 simulated weeks, plans waiting on the alerts
uvicorn app.main:app --reload        # http://localhost:8000/docs
```

**Frontend**, in a second terminal:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev                          # http://localhost:5173
```

Open the Dashboard and follow the **Guided demo** card. [docs/demo_script.md](docs/demo_script.md) is a 5-minute walkthrough.

**Tests:**

```powershell
cd backend; pytest -q                # about 440 tests, no network
cd frontend; npm test
```

**Deploying:** [docs/deploy.md](docs/deploy.md) covers Neon, Render and Vercel, every environment variable, and running against Postgres locally.

Never commit `.env`, API keys, Google credentials or database files.

## Roadmap

| # | Phase | What was built | Status |
|---|---|---|---|
| 0 | Foundation | Repo, FastAPI + React skeletons, database schema, health endpoint | Done |
| 1 | LLM layer | Provider router, JSON mode, cache, token meter, call logging, fake client for tests | Done |
| 2 | Synthetic data + simulator | Seeded year of data, LLM-written text data, simulated clock with attendance and disruptions | Done |
| 3 | ERP pages | Drivers, trainers, courses, rooms, sessions; calendar view | Done |
| 4 | Tracking + forecast | Target vs actual, show-up rates, year-end forecast, P(hit), alerts, dashboard | Done |
| 5 | Constraint checker | All booking and session rules with violation codes | Done |
| 6 | Solver | OR-Tools CP-SAT plus a greedy baseline | Done |
| 7 | Strategist agent | Impact digest, 5 strategies, solver as tool, refine round | Done |
| 8 | Disruption parser | Parsing, name matching, confirm step, re-forecast | Done |
| 9 | Ranking + alerts inbox | Pareto top 3, explainer, approve / reject | Done |
| 10 | Driver reminders | Personalised reminders and a measured show-up trial | Done |
| 11 | Calendar + live updates | Google Calendar sync with an outbox, live updates over server-sent events | Done |
| 12 | Responsible AI | Fairness page, metrics page, audit log with run timelines, leakage scan, optional reviewer | Done |
| 13 | Evaluation + deploy | Full-year evaluation, polish and guided demo, demo database, Postgres, hosted app | Done |

Each phase has a report in `docs/phase_XX_report.md`.

## Team and license

Team:

- Manogna Raju
- Kushi
- Sathvika

License: Academic project, not licensed for production use.
