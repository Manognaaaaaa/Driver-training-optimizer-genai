# Planner performance

The full-year evaluation measured about 10 s per alert for the v2 pipeline. This page shows where that time went and what changed.

**How it was measured:** `python -m scripts.profile_planner` (from `backend/`).
- It builds seed 42, runs the simulator for 20 weeks, then runs the full planner on each open alert: round 1 (5 specs), greedy, round 2 (2 replacements), ranking and explainer.
- The LLM is a `FakeLLMClient` with scripted replies, so these numbers are the pipeline **without LLM time**.
- Each step is timed by wrapping the function the planner calls.
- Machine: a 16-core Windows laptop. "Before" ran the old code (commit 4855f54) with the same script, right before "after", under the same conditions.

## Before

| Step | First Aid | Fuel Efficiency | Mean |
|---|---|---|---|
| show-up model | 0.00 | 0.00 | 0.00 |
| candidates (driver, session pairs) | 0.42 | 0.45 | 0.44 |
| impact digest | 0.01 | 0.01 | 0.01 |
| strategist LLM calls (fake) | 0.01 | 0.01 | 0.01 |
| **solver, 7 specs one after the other** (incl. checker and scores) | **9.50** | **14.26** | **11.88** |
| greedy plan | 0.02 | 0.01 | 0.02 |
| ranking | 0.00 | 0.00 | 0.00 |
| explainer (template) | 0.02 | 0.01 | 0.02 |
| other (DB writes, progress saves) | 0.08 | 0.08 | 0.08 |
| **Total (s)** | **10.07** | **14.84** | **12.46** |

An earlier profile of the same code, with more inside the solver step split out, showed the split: CP-SAT search 15.3 s, model building 0.29 s, levers and pruning 0.03 s, checker and scores 0.22 s (that run was slower overall because the machine was busy).

**What this says:**
- **CP-SAT search is about 95% of the time.** Everything else together is under 0.7 s.
- **Candidate pairs were already built once per run**, not once per spec (`run_planner` builds them and passes them to every spec). So that part of the request needed no change. Applying a spec's levers to them takes about 5 ms.
- **The old solver settings were not repeatable.** Each search used 4 workers with a 3 s wall-clock limit and a 3 s deterministic limit. In the measurements the clock stopped searches first (deterministic time reached 6.05 while the clock hit 3.01). A search stopped by the clock can return a different plan on a busier machine.
- **Most of the 3 s went to proving optimality.** Every spec had the same plan at a 1.5 s limit as at 3 s.

## What changed

1. **The solver is split into a pure search and a database step** (`backend/app/solver/cp_model.py`):
   - `search()` builds the model and runs CP-SAT. It touches no database or shared state.
   - `finish_search()` runs `check_plan` and the scores. These need the database.
2. **The specs of a round are searched at the same time** (`search_all` in `backend/app/llm/strategist.py`, a thread pool of `SOLVER_THREADS` = 8). CP-SAT releases Python's lock while it solves. The checker, scoring and storage then run on the main thread, in spec order, so the database is used by one thread only and plans are stored in the same order as before. Seeds are unchanged (`run.id * 100 + round * 10 + index`).
3. **Searches stop on work, not on the clock**, so the same seed gives the same plan, alone or in parallel:
   - First, one worker, stopped by deterministic time (`SOLVER_TIME_LIMIT_SECONDS` = 3) or once within 0.5% of the proven best (`SOLVER_GAP_LIMIT`).
   - Only if that does not prove the plan optimal, the interleaved 4-worker search runs too (also deterministic) and the better plan is kept. This handles hard specs: in the 50-spec stress test, one spec with moves and a 30% group cap found **no plan** with one worker and the optimal plan with the second search.
   - The wall clock (`SOLVER_WALL_LIMIT_SECONDS` = 15) is only a safety net. `solver_stats.stopped_by_clock` records if it ever stops a search; it did not in any test or profile run.

## After

| Step | First Aid | Fuel Efficiency | Mean |
|---|---|---|---|
| show-up model | 0.00 | 0.00 | 0.00 |
| candidates (driver, session pairs) | 0.47 | 0.45 | 0.46 |
| impact digest | 0.01 | 0.01 | 0.01 |
| strategist LLM calls (fake) | 0.01 | 0.01 | 0.01 |
| **CP-SAT searches, all specs of both rounds** | **1.29** | **1.18** | **1.24** |
| &nbsp;&nbsp;(sum of the single searches, if run one by one) | 3.13 | 2.84 | 2.98 |
| checker and scores | 0.10 | 0.10 | 0.10 |
| greedy plan | 0.01 | 0.01 | 0.01 |
| ranking | 0.00 | 0.00 | 0.00 |
| explainer (template) | 0.02 | 0.02 | 0.02 |
| other (DB writes, progress saves) | 0.08 | 0.08 | 0.08 |
| **Total (s)** | **2.01** | **1.86** | **1.93** |

**Result: 12.5 s to 1.9 s per alert without LLM time (6.5 times faster), under the 4 s target.**
- Two profile runs in a row gave the same ranked plans (same plan hashes) for both alerts.
- With the real LLM, add the strategist's two calls and the explainer. The Groq per-minute token limit, not the planner, then decides how fast alerts go through (see `docs/evaluation.md`).

## Quality and repeatability checks

- `tests/test_solver_seed42.py::test_parallel_search_is_identical_to_sequential`: 6 random specs on each of 3 seed-42 alerts. The plans and objectives are identical one by one, in parallel, and on a repeat.
- `test_fifty_random_solves_are_valid_and_fast`: 50 random specs. All plans pass the checker, no search is stopped by the clock, and the mean time stays under 3 s.
- `test_solver_gain_at_least_greedy` (seeds 42, 1, 2) still holds.
- **The plans are as good as before, not always the same plans.** The gains per spec matched the old settings in every alert profiled. Where several plans score equally, the new search can pick a different one from the old code, which itself could pick differently from run to run.

## Where the rest of the time goes

- **Candidates (0.46 s, now about a quarter of a run)** is built once per run. It enumerates every (driver, session) pair for the course with the booking rules. It is the next thing to speed up if needed.
- **A hard spec can take longer** (up to about 9 s in the stress test, when the second search runs). Because the specs of a round run in parallel, the slowest spec decides the round's time.
