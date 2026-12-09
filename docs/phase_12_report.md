# Phase 12 report: Responsible AI

**Status:** done.
- **Pages:** the Fairness, Audit log and Responsible AI pages were checked in the browser with real numbers. The run: seed 42, about 4 months simulated, the planner run on two alerts, and one plan approved.
- **Reviewer:** tested only with `FakeLLMClient`, because no LLM is reachable on this machine.

How everything is measured, the current numbers and the limits are in `docs/responsible_ai.md`.

## What was built

| File | What it does |
|---|---|
| `app/services/fairness.py`, `routers/fairness.py` | Burden per driver per plan; share vs pool by shift, depot and nationality; flag above 1.25; `GET /api/fairness/summary` |
| `app/services/responsible_ai.py`, `routers/responsible_ai.py` | Leakage scan; every metric against `TARGETS` with green / amber / red / no data; `GET /api/responsible-ai/metrics` |
| `app/services/audit_views.py`, `routers/audit.py` | `GET /api/audit` (filters, paging), `/api/audit/facets`, `/api/audit/export.csv`; planner run timeline |
| `app/routers/planner.py` | `GET /api/planner/runs/{id}/timeline` |
| `app/llm/reviewer.py`, `prompts/reviewer_v1.txt`, `schemas.ReviewerReply` | Optional reviewer of the provisional top 3 |
| `app/llm/prompts/strategist_refine_v3.txt`, `llm/strategist.py` | The refine round takes the reviewer note; `changed_outcome` is recorded |
| `frontend/src/pages/FairnessPage.tsx`, `lib/fairness.ts` | Bar chart with the 1.25 line, group table, plan list, note on `max_group_share` |
| `frontend/src/pages/AuditLogPage.tsx`, `lib/audit.ts`, `components/audit/*` | Filters in the URL, expandable key-value details, entity links, CSV, run timeline drawer |
| `frontend/src/pages/ResponsibleAiPage.tsx`, `lib/responsibleAi.ts` | Metric cards grouped by area, with status badges and links |
| `frontend/src/components/planner/PlannerPanel.tsx` | "Step-by-step timeline" link on each run |

## Decisions

- **Burden, as agreed:**
  - +1 per move
  - +1 per booking outside the preferred slot (14:00 on a day-shift day, 18:00 on a night-shift day)
  - +1 per booking on the day after a night shift
- **Pool:** active drivers who have not attended the course this year, at the plan's run time. The run time comes from the `planner_run_started` audit row.
- **What "proposed" covers:** the plans shown to a trainer, meaning plans with a rank, including ones later approved or superseded.
- **Solver vs checker:** a disagreement is a solver plan stored with status `invalid`. `result.finish` drops a plan the checker refuses and records it that way.
- **Leakage scan:**
  - looks for nationality values, not the word "nationality", because prompts tell the LLM never to mention it
  - the parser may see driver names (the trainer's own words)
  - reminders may see first names only
- **Reviewer:**
  - it sees shift and depot ratios, but nationality only as one unnamed number
  - its tokens and calls are kept apart from the strategist's run totals, as the explainer's are
  - a `send_back` without a note is treated as no send-back

## Tests

| Where | Count | What |
|---|---|---|
| `test_fairness.py` | 5 | Preferred slot and rest day; plan burden counts; shares, ratio and flag (including exactly 1.25); no burden gives no ratios; the API |
| `test_responsible_ai.py` | 5 | Leakage scan cases; templates clean; status rules; metrics shape on an empty DB; full reminder and parser prompts plus stored previews clean |
| `test_phase9_e2e.py` (extended) | – | Full strategist and explainer prompts clean; the run timeline ends with the approval |
| `test_audit_api.py` | 1 | Filters, newest first, date validation, facets, CSV |
| `test_reviewer.py` | 7 | Send-back true (the note reaches round 2 with v3; `changed_outcome` recorded); send-back false; send-back without a note; off by default; failure; prompt clean; `changed_outcome` |
| Vitest | – | Fairness, audit and Responsible AI helpers |

**Results:**
- backend: 432 passed
- frontend: 53 passed
- build and lint: clean (two older `jsx-key` warnings in master-data tabs are not from this phase)

## Browser check

**Setup:** seed 42, advanced to 23 April. The planner ran on First Aid and Fuel Efficiency (rule-based strategies, no LLM). "Highest chance of hitting target" was approved for First Aid. Approving "Fairest" for Fuel Efficiency was refused by the re-check, because the First Aid plan had taken the same room. Then two more weeks were simulated.

**Responsible AI page:** 7 of 19 metrics on target. Red ones:
- LLM failures, template fallbacks: there was no LLM
- fairness flags (see below)

Leakage is 0 of 154 prompts, and solver vs checker is 0 of 8.

**Fairness page:**
- One approved plan, 8 burden points, all rest-day bookings for rotating drivers in a night week.
- Rotating shows 4.25x, and five groups are flagged.
- This is a small-sample effect, and the docs say so.
- Proposed scope (6 plans, 114 points): only night 1.87x and rotating 1.39x are flagged.

**Audit log:**
- the "Trainer" filter shows the approval and the refused stale approval
- a row expands to key-value details
- the CSV export matches the filter
- `?run=1` opens the timeline: alert opened → … → "A trainer approved …"

**Fix found in the check:** the fairness bars did not draw while the browser pane ran in the background (the chart was stuck on its first animation frame). The animation is now off.

## Not done / next

- The reviewer has not been tried with a real model. Setting `REVIEWER_ENABLED=true` with a Groq key would show whether its flags are useful and how often `changed_outcome` is true.
- Phase 13 (evaluation and deploy) can reuse `GET /api/responsible-ai/metrics` as its scorecard.
