# Phase 9 report: Pareto ranking, explainer, alerts inbox, approve / reject

Status: done.

Phase 9 closes the planning loop. After a planner run the app now:
1. keeps the up to 3 best plans, each with a trade-off tag
2. has the AI write a short message about them, which code checks against the data
3. lets a trainer approve one plan (or reject plans) from the alerts inbox

An approval re-checks the plan, applies it in one transaction, queues the calendar sync and recomputes the forecast.

## What was built

| File | What it does |
|---|---|
| `app/services/ranking.py` | `select_top` (pure function on score records) and `rank_run` (stores `is_pareto`, `rank`, `tag`; supersedes the rest) |
| `app/llm/explainer.py` | Fact sheet, grounding check, one retry, deterministic template, `explain_alert` |
| `app/llm/prompts/explainer_v1.txt` | System prompt with rules and one example |
| `app/llm/schemas.py` | `ExplainerReply` and `ExplainerPlan` with the length limits |
| `app/llm/strategist.py` | `run_planner` ends with rank, then explain, then `plans_ready` (stages `ranking` and `explaining`) |
| `app/services/decisions.py` | `approve`, `reject`, `reject_all` |
| `app/routers/alerts.py` | `GET /api/alerts/{id}/plans`, `POST .../plans/{plan_id}/approve`, `POST .../plans/{plan_id}/reject`, `POST /api/alerts/{id}/reject_all` |
| `app/services/tracking_views.py`, `schemas/tracking.py` | Inbox order, `age_days`, `has_message` |
| `app/services/planner_runs.py` | A plain-English `text` per action, `alert_plans_view`, and the ranking and explainer trace in `run_view` |
| `app/services/errors.py`, `main.py` | `DomainError` can carry extra fields (the violations of a refused plan) |
| `app/llm/fake.py` | A scripted reply can be a function of the prompt (used by the end-to-end test) |
| `frontend/src/lib/inbox.ts`, `components/inbox/*` | The message card, plan cards, Approve / Reject dialogs, the hooks |
| `frontend/src/pages/AlertsPage.tsx`, `AlertDetailPage.tsx`, `components/planner/PlannerPanel.tsx` | The inbox list, the detail page, and "How these were made" |

## How it works

### Ranking
- **Inputs.** The run's valid, proposed plans with actions.
- **Drops.** Plans with an expected gain of 0 or less, and exact duplicates by `plan_hash` (the lowest id is kept).
- **Objectives.** Gain (higher is better), p_hit after (higher), changes = moves + bookings (lower), trainer hours (lower) and fairness gap (lower). A plan is dropped if another plan is at least as good on all five and better on one. Plans with identical scores do not knock each other out. Greedy competes like any plan, so it only shows up when nothing beats it.
- **Picks**, in this order:
  1. **Highest chance of hitting target.** Ties go to higher gain, then fewer changes, then the lower id.
  2. **Fewest changes**, among plans with a chance of at least 0.5. If no plan reaches 0.5, among all plans that were not dropped.
  3. **Fairest**: the lowest fairness gap.
- **A plan that wins two tags** keeps the first and lists the second as an extra tag on its card. The free slot goes to the next best plan by chance, tagged **"Strong alternative"**.
- **Everything else is superseded**: every other proposed plan of the alert, in this run and earlier runs. So only the newest picks can be approved.

### Explainer
- **Fact sheet** (built in code):
  - course, year, target, completions, forecast, chance before (%), main problem and reasons as short sentences
  - per plan: rank, tag, gain, chance after, moves, bookings, changes, new sessions (time, trainer, room) and fairness gap
  - no driver names, ids or nationality (rules 2 and 3)
- **Grounding** (in code):
  - every number in the text must be a sheet number (rounding and `72%` allowed, plus the day, hour and minute of listed times)
  - any trainer or driver name from the database that is not in the sheet fails
  - so does any run of 2 or more capitalised words that is not known vocabulary
  - every `plan_rank` must exist, and each ranked plan needs exactly one entry
- **Flow.** One call (`explainer` task, temperature 0.3, cached). If the check fails, one retry with the problem list (cache bypassed). After a second failure, an LLM error, or any other error, the deterministic template is used. An explainer problem never blocks valid plans.
- **Stored** in `alert.details["message"]`: the text, `source` (llm | template), `grounding` (ok, attempts, problems, error), `llm_call_ids`, `llm_call_id` and `prompt_version`. Audited as `alert_explained`.

### Approve and reject
- **Approve guards.** The alert must be `plans_ready`, and the plan must be one of its ranked proposed plans. Otherwise 409.
- **Re-check.** `check_plan` runs again with sim now (rule 4). If it fails, the plan is superseded, `plan_refused_stale` is audited, and the call returns **409 `plan_stale`** with the violations.
- **Apply.** One transaction, rolled back on any error:
  - new sessions with `source = "plan"`, then bookings (a cancelled row is reused), then moves (old booking cancelled, new one booked)
  - the plan becomes approved, the alert's other proposed plans superseded and the alert approved
  - `calendar_outbox`: `create` for new sessions, `update` for existing sessions whose roster changed
  - audit rows with actor `trainer`
  - a fresh forecast is written into `alert.details` as the new baseline, so the weekly check does not mark the approved alert "stale". `details.approved` keeps the before and after numbers.
- **Reject.** Rejecting one plan needs a reason (1 to 300 characters). When no ranked plan is left, the alert becomes `rejected`, so plans can be generated again. Reject all rejects every proposed plan and the alert.

### Inbox
- **List.** Plans ready first, then open, planning, no valid plans, rejected, approved and resolved, then newest update first. Each row shows the risk badge, course, main problem, forecast, status ("Needs a decision" when plans are ready) and age. A row click opens the detail page; "Quick view" keeps the old drawer.
- **Detail.**
  - the message, labelled "AI-written, checked against data" or "Template"
  - up to 3 plan cards side by side: tag(s), headline, trade-off, extra completions, chance before → after, booking changes, new sessions, fairness, and an expandable list of changes ("Book Ravi Kumar (D123) into First Aid, Tue 13 Jan, 14:00")
  - Approve (confirm dialog), Reject (reason dialog) and Reject all
  - a refused approval shows the violations in plain words
  - "How these were made" folds the Phase 7 strategy cards by round, token use and the ranking counts
  - every decision refreshes all queries, so the Dashboard and Calendar update

## Live check in the browser (dev database, seed 42, Thu 12 Mar)

No LLM key is set on this machine, so the run used the built-in strategies and the template message. A live AI message has not been tried yet.

1. **Inbox.** It listed First Aid (high, not enough seats, 161 of 260) and Fuel Efficiency (high, low show-up).
2. **Plans.** "Generate plans" on First Aid gave 3 cards: Highest chance (4 new sessions, 48 bookings, +38.7), Fewest changes (2 new sessions, 24 bookings, +19.3) and Fairest (24 bookings, +2.2).
3. **Approve.** Approving the first plan created 4 sessions and 48 bookings. The forecast went from 161 to 197 completions, the other cards became "Not chosen", and a toast confirmed it.
4. **Calendar.** The new First Aid sessions show, full, on Sun 15 and Mon 16 Mar.
5. **Courses data.** First Aid shows 196.8 projected and the alert is approved.

The chance of hitting 260 stays at 0%, because First Aid cannot reach its target this year whatever is scheduled. The first template said "raise the chance to as much as 0%". It now says the plans add about N completions but the target stays out of reach.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 378 passed (31 new) |
| Ranking | Dominance, ties, one plan with two tags, the 0.5 fallback, zero gain and duplicates dropped, a dominated greedy plan left out, fewer than 3 plans, and `rank_run` storing and superseding |
| Explainer | The sheet has no ids or driver names. A good reply passes with rounding and %. A wrong number, an invented name, a real driver's name and a bad rank are each caught. One retry fixes a reply. Two failures give the template, and so does an unavailable LLM. The template is always grounded |
| Decisions | Approve applies sessions, bookings, moves, the outbox and audit rows. A failure forced on the second booking leaves nothing written. An inactive driver makes the plan stale: 409 with violations and the plan superseded. Reject, reject all, the reason check and 404s are covered |
| End to end | Open alert → run → ≤3 tagged plans → AI message (source `llm`, grounded) → approve → projected and booked seats go up, outbox rows pending, alert not stale |
| Frontend | `vitest` 36 passed (6 new). `tsc` and the build are clean, and lint reports no warnings in the new files |

## Changes from the plan

- **Run totals stay the strategist's.** `run.total_tokens` and `llm_calls` still count only the strategist, so the Phase 7 metrics keep their meaning. The explainer's calls and tokens are in `run.details["explainer"]` and shown in "How these were made".
- **Two Phase 7 tests were updated.** Ranking now supersedes plans after the refine round. The tests also count strategist calls only, because the explainer makes a call at the end of each run.
- **`FakeLLMClient` accepts a function** as a scripted reply, so the end-to-end explainer reply can use the real fact sheet.
- **Plan status labels.** A plan superseded by another approval shows "Not chosen". "No longer fits" is kept for plans refused at approval.
- **Local setup.** The app ran on macOS with Python 3.13 (CLAUDE.md says 3.12). Every test passed on 3.13. The commands in CLAUDE.md stay PowerShell.

## Notes for later phases

- **Phase 11.** `calendar_outbox` now gets pending `create` and `update` rows on approval. Disruption cancellations still queue nothing (see the Phase 8 note).
- **Phase 12.** `alert.details.message.grounding` (attempts, problems) and the `alert_explained` audit rows give the grounding failure rate. The capitalised-name rule is a heuristic: watch for false positives on new vocabulary.
- **Phase 13.** Run the explainer live (Groq `gpt-oss-20b`) on a few alerts and record how often the first reply is grounded.
