# Phase 7 report: strategist agent

Status: done.

Phase 7 adds the main generative part. For an alert, the LLM reads a digest of counts and writes 5 different strategy specs. The Phase 6 solver turns each spec into a plan, and the checker re-checks it. The LLM then sees the scores once and keeps some specs and replaces others. A trainer starts all of this with one click on the alert page and watches the progress. Everything is stored and audited. Ranking, the alert text and approval come in Phase 9.

## What was built

| File | What it does |
|---|---|
| `app/services/impact_digest.py` | `build_digest`: what the LLM is told. Counts, rates and plain words, about 400 tokens. It is built from the solver's own candidates, so "levers possible" matches what a plan can do |
| `app/llm/prompts/strategist_v2.txt`, `strategist_refine_v2.txt` | The round 1 and round 2 prompts. The v1 files are kept, because the first live run used them |
| `app/llm/schemas.py` | `StrategiesReply` and `RefineReply`. Specs arrive as loose dicts and each one is validated with `StrategySpec` on its own |
| `app/llm/strategist.py` | `run_planner`: rounds, validation, duplicate check, solving, fallbacks, storage, trace and audit. `execute_run` is the background entry point |
| `app/services/planner_runs.py` | Starting a run, the 409 guards, the run view (employee codes and readable session labels, no ids), metrics, and the startup cleanup |
| `app/routers/planner.py` | `POST /api/planner/runs`, `GET /api/planner/runs`, `GET /api/planner/runs/{id}` and `GET /api/planner/metrics` |
| `app/routers/sim.py` | Advance and reset return 409 `planner_running` while a run is active |
| `app/database.py` | `ensure_columns`: adds new columns to an existing SQLite file at startup |
| `models/planning.py` | New columns `planner_runs.details`, `strategy_specs.status` and `strategy_specs.note` |
| `frontend/src/pages/AlertDetailPage.tsx`, `components/planner/*`, `lib/planner.ts` | The alert page: "Generate plans", live progress, strategies by round, and the plan scores |
| `scripts/strategist_smoke.py` | The live smoke test on a copy of the database. Writes `docs/strategist_report.md` |

## How a run works

1. **Start.** `POST /api/planner/runs` queues a run, sets the alert to `planning` and starts a background task with its own session. Sim advance and reset return 409 until the run ends.
2. **Digest.** The candidates and the show-up model are built once. The digest holds:
   - target, gap, forecast and the reasons in words
   - free and booked seats in the next 6 weeks
   - drivers who can be enrolled, by shift and depot
   - drivers in clashing slots
   - show-up by shift and hour
   - trainer hours and slots left
   - which levers are possible, and which ones need `add_sessions`
3. **Round 1.** One LLM call at temperature 0.8, with a sample nonce per run, so a new run gets fresh specs. For each spec:
   - an invalid spec is stored as `invalid` with the reason
   - a near duplicate (same levers, normalised weights within L1 0.15) is stored as `duplicate` and not solved
   - each other spec is solved with its own seed
   - greedy runs once as a baseline
4. **Round 2.** One LLM call with a short digest, the specs without their rationales, and a score table:
   - Specs named in `keep` stay.
   - A replacement names the spec it replaces. That spec becomes `replaced`, and any spec neither kept nor replaced becomes `dropped`. Their plans become `superseded`.
   - Replacements are validated, checked for duplicates against the kept specs, and solved.
5. **Finish.** The alert goes to `plans_ready` if any proposed plan is valid. Otherwise it goes to `no_valid_plans`, with the reason in the alert details.

**The trace** in `planner_runs.details` records, for each round:
- the LLM call ids, provider, model, tokens and latency
- valid, invalid and duplicate counts
- what was kept, replaced or dropped, and why

**Audit rows:**
- `planner_run_queued` (trainer)
- `planner_run_started` (system)
- `strategies_generated` (agent, or system for the fallback)
- `plans_solved` (system, one per round)
- `strategies_refined` (agent)
- `planner_run_finished` and `alert_status_changed` (system)
- `planner_run_failed` (system)

**Fallbacks:**
- **Round 1 fails, or every spec is invalid:** the 5 built-in specs (source `fallback`), with no round 2.
- **Round 2 fails:** round 1 stands.
- **An unexpected error:** the run is marked `failed` and the alert goes back to `open`. A run left behind by a server restart is failed the same way at startup.

## Live results

**`python -m scripts.strategist_smoke --alerts 2` on Groq** (`docs/strategist_report.md`):

| Course | LLM calls | Tokens (round 1 + round 2) | LLM latency | Valid specs | Replaced | Valid plans | Best gain | Greedy gain |
|---|---|---|---|---|---|---|---|---|
| First Aid | 2, Groq | 6,354 (4,318 + 2,036) | 6.6 + 1.9 s | 6 of 7 | 2 | 5 | 41.2 | 21.2 |
| Fuel Efficiency | 2, Groq | 6,434 (4,077 + 2,357) | 6.1 + 2.1 s | 7 of 7 | 2 | 6 | 25.5 | 20.4 |

**One click in the browser** (dev database, First Aid, Thu 21 May):
- the page showed the progress, then 4 valid plans plus greedy, "2 AI calls, 5,841 tokens, 22.5 s, by groq, gemini"
- sim advance returned 409 `planner_running` during the run
- the round 2 replacement gave the run's best plan: 44.7 extra completions, against 21.2 for greedy

**`GET /api/planner/metrics` after that run:**

| Metric | Value |
|---|---|
| Valid spec rate | 1.0 |
| Duplicate rate | 0 |
| Refine replacement rate | 0.2 |
| Tokens per run | 5,841 |
| Valid plan rate | 1.0 |
| Solver and checker disagreements | 0 |
| Fallback rate | 0 |

**What the live runs taught us:**
- **v1 prompts gave empty plans.** The AI kept proposing "moves only" or "larger rooms" without `add_sessions`, and those plans came out empty. Two causes:
  - The digest said drivers were movable, but only into new sessions, because every existing First Aid and Fuel Efficiency seat is at 09:00.
  - The prompt never said that larger rooms and evening slots only apply to new sessions.

  The v2 digest splits movable drivers into "into existing sessions" and "only into new sessions", and marks such levers with `"needs": "add_sessions"`. The v2 prompts explain this. After the change, no spec gave an empty plan for a missing lever.
- **The AI twice used a weight name as a priority** (`"priority": ["trainer_load"]`). Validation drops that spec, as the phase asks.
- **Tokens.** The first v2 run used 7,233 tokens. Round 2 now gets a short digest, no rationales and low reasoning effort, which takes round 2 from about 3,500 to about 2,200 tokens. Round 1 still varies between about 3,100 and 4,300 with the model's reasoning.
- **Groq's limit of 8,000 tokens a minute.** The router counts the worst case (prompt plus the 4,000-token reply limit). So right after round 1, round 2 often goes to Gemini in the app, as the browser run showed. That is the intended fallback. The smoke script waits up to 60 s for Groq instead, which is why its run time is about 75 s against about 23 s in the app.
- **Moves never win** on this data, the same as Phase 6. The AI's move-focused specs end up as small new-session plans.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 302 passed (20 new) |
| Digest | No driver name, employee code, "nationality" or `*_id` key. Under 1,400 tokens. Levers match the solver |
| Strategist with FakeLLMClient | Happy path (5 specs, round 2 keeps 3 and replaces 2, exactly 2 calls, tokens summed). Invalid and duplicate specs. LLM unavailable, so the fallback is used. Round 2 broken, so round 1 stands. Prompts hold no names, codes, "nationality" or id keys. Every valid stored plan passes `check_plan` again. `no_valid_plans` with a reason. Full audit trail. A failed run releases the alert. Text cleaned to plain punctuation |
| Planner API | 202 then a finished run, 404s, 409 on a second run and on sim advance and reset, a resolved alert refused, stale runs failed at startup, metrics values |
| `ensure_columns` | Adds the missing columns once. The dev database got the 3 new columns and kept its data |
| Frontend | `vitest` 21 passed (5 new). `tsc`, lint and build are clean. No console errors on the alert page |

## Changes from the plan

- **Commits.** Round 1 and the refine round went into one commit, because they share the run state and storage code. Three extra commits came out of the live runs: text clean-up, v2 prompts with a leaner round 2, and the smoke script.
- **Prompt v2.** The digest and prompts changed after the first live runs (see above), so the prompt version went up. The v1 files stay for the `llm_calls` rows that name them.
- **Low reasoning effort for round 2.** The plan kept the strategist on medium for both rounds. Round 2 now asks for low, to stay under the token target.
- **The prompt never contains the word "nationality".** The first draft said "never mention ... nationality". The prompt-safety test caught it, so the prompts now say "people or ID numbers".
- **The digest is about 400 tokens**, against about 1,200 planned. A smaller digest leaves more of the token budget for the model's reasoning.
- **`refine_replacement_rate`** is the number of replacements proposed divided by the round 1 specs solved.
- **Spec names and rationales** are cleaned to plain ASCII punctuation. The model writes non-breaking hyphens.

## Notes for later phases

- **Phase 9 (ranking, explainer, approval).** Rank only plans with status `proposed` and `is_valid`. Use `scores` from `score_plan`, and `changes_by_shift` and `changes_by_depot` for the fairness tags. The run view's readable actions are ready for the UI. Call `check_plan` again before applying.
- **Phase 8 (disruptions).** `recompute_course` and a new run reuse this path. A run blocks sim changes, and a disruption should check `active_run` too.
- **Phase 13.** `strategist_smoke` and `/api/planner/metrics` feed the evaluation.
