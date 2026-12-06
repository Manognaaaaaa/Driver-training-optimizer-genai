# Phase 6 report: solver

Status: done.

Phase 6 turns a strategy spec into an exact plan. For one alert and one spec, an OR-Tools CP-SAT model picks which drivers go to which sessions and which new sessions to open. Every plan then goes through `check_plan` (CLAUDE.md rule 4). A greedy baseline gives a comparison and a fallback for when there is no LLM spec. No LLM is used, and nothing here writes to the database. Phase 7 will store runs and plans, with audit rows.

## What was built

| File | What it does |
|---|---|
| `app/llm/schemas.py` | `StrategySpec`, `Weights` (normalised, all zeros rejected) and `Caps`. The strategist fills the same schema in Phase 7 |
| `app/solver/specs.py` | 5 hand-written specs for the eval (fill seats, fit shifts, add sessions, larger evening sessions, balanced), plus `GAP_FOCUS` for the comparison with greedy |
| `app/services/constraints.py` | New `move_allowed` helper. It runs the same move checks as `check_plan` and leaves the snapshot unchanged |
| `app/solver/showup.py` | Show-up model: the chance a driver attends a session, from this year's finished bookings by shift fit, slot hour and course |
| `app/solver/candidates.py` | Everything the solver may choose from for one alert: existing sessions with free seats, candidate new sessions, and allowed (driver, session) pairs with their gain. Built once per alert and reused for every spec |
| `app/solver/cp_model.py` | `solve(db, alert, spec, seed)`, the CP-SAT model |
| `app/solver/greedy.py` | `greedy(db, alert)`, the baseline |
| `app/solver/result.py` | `SolverResult`, `build_plan` and `finish`. `finish` runs `check_plan` and drops any plan that fails it |
| `app/services/ranking.py` | `score_plan`: scores a plan from its actions alone, not from the solver's numbers |
| `app/routers/solver.py` | `POST /api/solver/try {alert_id, spec, seed?}`, a dry run that returns plan, scores, stats and check |
| `scripts/solver_eval.py` | `python -m scripts.solver_eval --seed 42 --weeks 20 --alerts all`. Writes `docs/solver_eval.md` |

## How it works

- **Gain is measured against the Phase 4 forecast**, so the solver gets no credit for what the forecast already counts:
  - an enroll into an existing free seat gains p − fill × show
  - a seat in a new session gains p
  - a move gains p(new session) − p(current session)

  The total is capped at the shortfall, max(0, min(target, ceiling) − projected), where ceiling = attended + drivers left. A course whose pool is used up gets "no improvement" honestly.
- **Only checker code decides what is allowed.** Pairs come from `driver_can_book` and `move_allowed`, and new slots from `trainer_can_run` and `room_can_host`. The model adds the rules that link choices together: capacity, at least 4 drivers per new session, trainer weekly load, no trainer or room used twice at once, at most 60 actions, and the group share cap.
- **Moves are safe in any order.** A move into an existing session may only use a seat that was free before the plan. The plan is written as adds, then moves, then enrolls.
- **Levers and caps** switch parts of the model on or off: no enrolls into existing sessions without `fill_free_seats`, no moves without `move_to_fitting_shift_slot` (or with `max_moves_per_driver=0`), no new sessions without `add_sessions` (or with `max_new_sessions=0`), and 18:00 new sessions only with `use_evening_slots`. `larger_sessions` sizes new sessions to the room. `prefer_high_show_up` drops pairs below the course's show-up rate. `target_shift` limits enrolls to one shift.
- **Objective**, in completion equivalents (100,000 points per completion):
  - gain closed × weight
  - p_hit gain × 20 × weight (a table over the gain)
  - minus 0.1 per move, 0.1 per trainer hour and 0.1 per change in the largest group, each × its weight
  - a tiny cost per action, and small tie-breaks for the spec's priorities
- **Same seed, same plan.** 4 workers with `interleave_search` and a deterministic time limit. Tested.

## Evaluation (seed 42, week 20, sim now Thu 21 May)

| Course | Spec | Status | Time (s) | Gain | p_hit | Moves | Enrolls | New | Fairness gap | Valid |
|---|---|---|---|---|---|---|---|---|---|---|
| First Aid | Fill free seats | no_candidates | 0.00 | 0.0 | 0.00 -> 0.00 | 0 | 0 | 0 | 0 | empty |
| First Aid | Move to fitting slots | ok | 0.37 | 21.2 | 0.00 -> 0.00 | 0 | 24 | 2 | 20 | yes |
| First Aid | Add sessions | ok | 3.05 | 42.4 | 0.00 -> 0.00 | 0 | 48 | 4 | 32 | yes |
| First Aid | Larger evening sessions | ok | 2.28 | 28.7 | 0.00 -> 0.00 | 0 | 32 | 2 | 16 | yes |
| First Aid | Balanced and fair | ok | 3.06 | 21.2 | 0.00 -> 0.00 | 0 | 24 | 2 | 12 | yes |
| First Aid | Close the gap | ok | 3.11 | 43.0 | 0.00 -> 0.00 | 0 | 48 | 4 | 32 | yes |
| First Aid | Greedy baseline | ok | 0.02 | 21.2 | 0.00 -> 0.00 | 0 | 24 | 2 | 15 | yes |
| Fuel Efficiency | Fill free seats | no_candidates | 0.01 | 0.0 | 0.00 -> 0.00 | 0 | 0 | 0 | 0 | empty |
| Fuel Efficiency | Move to fitting slots | ok | 3.09 | 20.4 | 0.00 -> 0.12 | 0 | 24 | 2 | 24 | yes |
| Fuel Efficiency | Add sessions | ok | 3.14 | 33.4 | 0.00 -> 0.73 | 0 | 48 | 4 | 36 | yes |
| Fuel Efficiency | Larger evening sessions | ok | 3.14 | 27.6 | 0.00 -> 0.31 | 0 | 32 | 2 | 32 | yes |
| Fuel Efficiency | Balanced and fair | ok | 3.12 | 19.1 | 0.00 -> 0.09 | 0 | 24 | 2 | 12 | yes |
| Fuel Efficiency | Close the gap | ok | 3.10 | 33.4 | 0.00 -> 0.54 | 0 | 40 | 4 | 36 | yes |
| Fuel Efficiency | Greedy baseline | ok | 0.03 | 20.4 | 0.00 -> 0.12 | 0 | 24 | 2 | 24 | yes |
| Hazmat Awareness | Fill free seats | no_improvement | 0.05 | 0.0 | 0.77 -> 0.77 | 0 | 0 | 0 | 0 | empty |
| Hazmat Awareness | Move to fitting slots | no_improvement | 0.76 | 0.0 | 0.77 -> 0.77 | 0 | 0 | 0 | 0 | empty |
| Hazmat Awareness | Add sessions | no_improvement | 0.51 | 0.0 | 0.77 -> 0.77 | 0 | 0 | 0 | 0 | empty |
| Hazmat Awareness | Larger evening sessions | no_improvement | 0.20 | 0.0 | 0.77 -> 0.77 | 0 | 0 | 0 | 0 | empty |
| Hazmat Awareness | Balanced and fair | no_improvement | 0.40 | 0.0 | 0.77 -> 0.77 | 0 | 0 | 0 | 0 | empty |
| Hazmat Awareness | Close the gap | no_improvement | 0.16 | 0.0 | 0.77 -> 0.77 | 0 | 0 | 0 | 0 | empty |
| Hazmat Awareness | Greedy baseline | no_improvement | 0.01 | 0.0 | 0.77 -> 0.77 | 0 | 0 | 0 | 0 | empty |

- 21 runs, 12 non-empty plans, **12 valid (100%)**.
- Time is model build plus solve. CP-SAT itself stops at 3 s, and building the model adds up to about 0.15 s.

What the numbers say:
- **First Aid** can only gain through new sessions. Its p_hit stays at 0 because even every driver left would not reach the target. The plans add the most completions the course can still get (43 at most).
- **Fuel Efficiency** gains up to 33 completions. p_hit rises from 0 to 0.73 with 4 new sessions.
- **Hazmat Awareness** is a pool gap. No scheduling can help, and every spec says so.
- **"Fill free seats" finds nothing on either course.** All their future sessions in the horizon start at 09:00. A 09:00 to 13:00 session clashes with the day shift, and night drivers cannot start before 12:00, so no driver can be added.
- **No moves at week 20.** Moves are allowed and tested, but here a seat is worth more to a new driver (about +0.8) than to a moved one (about +0.2), and seats are the limit.
- **CP-SAT against greedy:** the gap spec gets 43.0 against 21.2 on First Aid and 33.4 against 20.4 on Fuel Efficiency. Greedy is capped at 2 new sessions.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 282 passed (35 new) |
| Hand-built world (`test_solver.py`, 12 tests) | Capacity, shift fit, rest and trainer load hold. Each lever and cap switched off removes its actions. Evening slots only with the lever. `target_shift` and the group share cap hold. Same seed gives the same plan. The solver's gain matches `score_plan`. A higher changes weight gives no more moves. Greedy is valid. The solver writes nothing |
| 50 random (alert, spec) solves on seed 42, week 20 | Every non-empty plan passes `check_plan`. Every solve is within 3 s + 1.5 s allowance |
| Solver gain ≥ greedy with the gap spec | Holds on 9 of 9 alerts on seeds 42, 1 and 2 (the bar was 80%). The solver is ahead on all 5 alerts where any gain is possible (for example 42.6 against 22.0, and 22.1 against 19.0). Both get 0 on the other 4 |
| `python -m scripts.solver_eval --seed 42 --weeks 20 --alerts all` | 100% of non-empty plans valid |
| Live `POST /api/solver/try` on the dev database (Thu 21 May), First Aid alert, gap spec | Status ok, 4 new sessions and 48 enrolls, gain 43.0, valid. Row count 1939 before and 1939 after |

## Changes from the plan

- **Objective scale.** The plan divided each term by a natural scale (moves / 20 and so on). That made moves never worth it, so the terms are in completion equivalents instead, with fixed costs per move, trainer hour and fairness change (see above).
- **Pruning.** Each session keeps the best 3 drivers per seat and each driver keeps the best 8 sessions. Without this, CP-SAT often found no plan in 3 s.
- **Warm start.** A simple spec-aware plan is given as a hint, so the solver starts from a useful plan, not from an empty one.
- **Presolve settings.** `symmetry_level=0` and `find_big_linear_overlap=False`. These presolve passes used most of the time budget without helping.
- **No hint repair.** `repair_hint=True` with `interleave_search` crashed the whole process in OR-Tools ("heuristics.fixed_search != nullptr") in 7 of 15 stress runs. Without it, 10 of 10 runs finished with the same plans. It is off.
- **Candidate new sessions** keep the best 20 daytime and 10 evening slots, at most 2 per slot, so evening slots are not crowded out.
- **"Fit shifts" also adds sessions** (up to 2). At week 20 there are no fitting sessions to move drivers into without it.
- **Empty plans** keep the checker's `EMPTY_PLAN` answer. The status (`no_candidates`, `no_improvement`, `infeasible`) and reason say why the plan is empty, and the eval shows them as "empty", not invalid.
- **Greedy never moves drivers.** It fills existing seats, then opens up to 2 new sessions, and stops at the shortfall.

## Notes for later phases

- **Phase 7 (strategist).** Give the strategist the impact digest and, after round 1, each spec's scores (gain, p_hit, moves, new sessions, fairness gap). Never pass the plan's ids. Store each solver run, spec and plan with an audit row (rule 9). Build the candidates once per alert and pass them to every `solve` call.
- **Phase 9 (ranking).** `score_plan` gives the numbers for the Pareto ranking and the trade-off tags.
- **Phase 13.** The live endpoint took about 4 s, because it also builds the show-up model and candidates.
