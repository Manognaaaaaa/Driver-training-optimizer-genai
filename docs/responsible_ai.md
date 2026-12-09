# Responsible AI

This note explains how Training Optimiser keeps its AI parts honest and measurable. It covers:
- what is measured and how
- the current numbers
- the limits of these numbers

Everything here is visible in the app on the **Responsible AI**, **Fairness** and **Audit log** pages.

## The design rules behind it

- **The AI suggests; code decides and checks.**
  - The strategist LLM only chooses what kind of plan to try (a strategy spec).
  - The OR-Tools solver decides which driver goes to which session.
  - The constraint checker (`check_plan`) re-checks every plan before it is stored as valid, and again before it is applied.
  - No plan changes the schedule until a trainer approves it.
- **The AI never writes to the database.** Only services do, and every change is written to `audit_log`. Every LLM call is written to `llm_calls`.
- **No ids, no employee codes, no nationality in prompts.**
  - Prompts get counts, rates, course names and (for the explainer) trainer and room names.
  - Code maps any names the parser reads back to records.
  - Nationality is read only by the fairness check, in code, after a plan exists.
- **Grounding.** The explainer and the reminder writer must state only facts from a fact sheet. A checker compares the text with the facts; on failure the text is retried once and then replaced by a fixed template.

## What is measured

All metrics come from `GET /api/responsible-ai/metrics` (`app/services/responsible_ai.py`).
- Each one has a value, a target, the number of cases it rests on, and a status:
  - **green**: on target
  - **amber**: close
  - **red**: off target
  - **grey**: no data yet
- The targets live in one table, `TARGETS`, in that file.

| Area | Metric | Target | Source |
|---|---|---|---|
| Fairness | Groups above 1.25x burden in approved plans | 0 | `services/fairness.py` |
| Strategist | Specs that pass the schema | at least 95% | `strategy_specs.is_valid` (LLM specs only) |
| Strategist | Near-duplicate specs | at most 10% | `strategy_specs.is_duplicate` |
| Strategist | Round-1 specs replaced or dropped in the refine round | at most 60% | `strategy_specs.status` |
| Solver vs checker | Solver plans the checker refused | 0 | `plans.solver_stats.status == "invalid"` |
| Parser | Entity match accuracy (labelled set) | at least 90% | `docs/parser_eval.md` |
| Parser | Wrong auto-resolves (labelled set) | 0% | `docs/parser_eval.md` |
| Parser | Typed events that needed a trainer to confirm | at most 25% | `disruption_parsed` audit rows |
| Parser | Parsed messages a trainer rejected | at most 10% | `disruption_events.status` |
| Explainer | Alert messages grounded on the first try / after a retry / template | at least 80% / at most 20% / at most 10% | `alerts.details.message.grounding` |
| Reminders | Written by the AI and grounded / template | at least 90% / at most 10% | `reminders.source` (treatment group) |
| Privacy | Stored prompts with ids, codes, names or nationality | 0 | leakage scan over `llm_calls.prompt_preview` |
| Privacy | Prompt templates that mention a nationality or a code | 0 | leakage scan over `app/llm/prompts/*.txt` |
| Reliability | LLM calls that failed or fell back | at most 5% | `llm_calls.status` |
| Reliability | Calls answered from the cache | at least 10% | `llm_calls.cache_hit` |
| Reliability | Tokens per alert (planner and explainer) | at most 40,000 | `llm_calls` by planner run and alert |

The page also shows calls by provider and by task.

### Fairness: who carries the burden

**Burden.** A plan's burden on one driver is the sum of:
- **1 per move:** the driver is moved to another session.
- **1 per booking outside the preferred slot.** The preferred slot is the one right after rest:
  - 14:00 on a day-shift day
  - 18:00 on a night-shift day
  - rotating drivers follow that week's shift
- **1 per booking on a rest day:** the session falls on a day the driver came off a night shift that morning.

**Pool.** The drivers the plan could have touched: active drivers who have not attended the course this year, at the time the plan was made.

**Ratio.** For each group (shift, depot, nationality):
- ratio = (group's share of the burden) / (group's share of the pool)
- 1.0 means the group carries exactly its share
- a group is flagged when the ratio is above **1.25** and its burden is above 0

**Scope.** `GET /api/fairness/summary?scope=approved|proposed&from&to` totals the burden and the pools over every plan in scope. The page has a tab per grouping, a bar chart with the 1.25 line, a table and the plan list.

**Before and after the plan is made:**
- **Before:** the solver caps any one shift or depot's share of a plan's changes through each strategy's `max_group_share`.
- **After:** nationality is not a solver input and never reaches the AI. It is only checked here, after the plan is made.

### Leakage scan

`scan_text` looks for:
- **Nationality:** a country or demonym from `rules.NATIONALITY_WORDS`, plus every nationality value in the drivers table.
  - The bare word "nationality" is allowed, because several prompts say "never mention nationality".
- **Employee codes:** `D` plus four digits.
- **Id fields:** JSON keys named `id` or ending in `_id` / `_ids`.
- **Driver full names:** everywhere except the parser, which reads the trainer's own words.
- **Trainer names:** in the strategist and reviewer prompts.

What is scanned:

| Where | What | How often |
|---|---|---|
| Live database | every stored prompt preview (the first 200 characters of the user message) | each time the metrics are read |
| Live database | every prompt template file | each time the metrics are read |
| Tests | the **full** prompts of the strategist, explainer, reminders, parser and reviewer, sent through `FakeLLMClient` | every test run |

The test scans are in `test_responsible_ai.py`, `test_phase9_e2e.py` and `test_reviewer.py`. Every scan must come back empty.

### Optional reviewer agent

The reviewer is off by default. Turn it on with `REVIEWER_ENABLED=true`; the model is set by `REVIEWER_MODEL`.

**What it sees.** After round 1 is solved, it gets the provisional top 3 plans (the same Pareto ranking the trainer would see) with:
- gain, chance of hitting the target, moves, enrolls, new sessions
- burden
- the shift and depot ratios
- one bare number for the highest ratio of another protected grouping (nationality), with no group names

**What it returns.** Flags (plan rank, issue, severity) and `send_back`, plus a note.
- **On send-back:** the note goes into the refine round (prompt `strategist_refine_v3`).
- **What is recorded:** `run.details["reviewer"]` holds the flags, the note, the provisional and final top 3, and `changed_outcome` (whether the final top 3 differ from the provisional one). The audit log gets `reviewer_done` and `reviewer_outcome`.
- **If it fails:** the run goes on as if the reviewer were off.

### Audit log and the planner run timeline

The Audit log page lists every audit row:
- filters: who, what, on what, and sim dates
- each row expands to readable key-value details
- entity links: alert, plan → its alert, planner run → timeline
- a CSV export of the filtered rows: `GET /api/audit/export.csv`

The **run timeline** (`GET /api/planner/runs/{id}/timeline`) tells one planner run as a story:
1. alert opened
2. digest
3. LLM round 1
4. solver and checker
5. reviewer
6. round 2
7. ranking
8. message
9. the trainer's decision

It opens from the audit log and from "Step-by-step timeline" in the alert's planner panel.

## Current numbers

The run: seed 42, simulated to 23 April 2026. The planner ran on the two open alerts (First Aid, Fuel Efficiency). One plan was approved, then the simulation ran two more weeks. **No LLM was reachable on this machine** (Ollama off, no API keys), so the rule-based strategies and the templates were used throughout.

**On target:**
- Leakage: 0 of 154 stored prompts, 0 of 14 templates.
- Solver vs checker: 0 of 8 solver plans refused.
- Parser on the labelled set: 100% entity match, 0% wrong auto-resolves (from `docs/parser_eval.md`, `disruption_parser_v1`).
- The approval re-check worked. The second approval (Fuel Efficiency, "Fairest") was refused, because the first approved plan had since taken the same room on Mon 4 May.

**Red, because there was no LLM:**
- LLM failure rate is 100%: 154 calls, all errors from the unreachable Ollama.
- Explainer and reminders fell back to the template 100% of the time (2 alert messages, 160 reminders).
- Strategist metrics have no data: both runs used rule-based strategies.

**Red, fairness:**
- In approved plans, 5 groups are above 1.25x and the highest is rotating shift at 4.25x. This comes from a **single plan with 8 burden points**:
  - all 8 are rest-day bookings for rotating drivers who were in a night week
  - one 8-point plan cannot be spread evenly over 3 shifts, 3 depots and 8 nationalities, so the flags here mostly show the small sample
- Over all 6 proposed plans (114 burden points), only night (1.87x) and rotating (1.39x) shifts are flagged. Nationality and depot stay under 1.25. This is the expected pattern: with the chosen rest-day definition, almost every new booking for a night-shift driver counts as burden.

Run the same steps with an API key set (see `.env.example`) to fill in the strategist, grounding and reliability numbers.

## Known limits

- **Synthetic data.** Drivers, shifts, show-up behaviour and disruptions are simulated from seeded rules. The numbers describe the simulator, not a real depot.
- **Reminder effect.** The reminder uplift is a simulation assumption (`REMINDER_EFFECT`), not a measured effect.
- **Small parser evaluation set.** It has 60 messages and 70 labelled events, all written for this project. 100% on it does not mean 100% on real trainer messages.
- **Rule-based fallback.** Without an LLM, the strategist uses fixed strategies and the messages use templates. The app keeps working, but the AI-quality metrics have nothing to measure.
- **Burden definitions** were chosen for this project:
  - preferred slot = right after rest; rest day = the day after a night shift
  - the rest-day rule makes night-shift burden run high by design
  - a single small plan can flag several groups; read the ratio together with the burden count
- **Preview-only scan in production.** `llm_calls` keeps only a 200-character preview of each prompt, so the live scan sees the start of each prompt only. The full prompts are scanned in the tests.
- **The reviewer is tested only with a fake LLM.** Its value with a real model has not been measured.
