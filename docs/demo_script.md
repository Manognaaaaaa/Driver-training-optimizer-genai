# 5-minute demo script

This walkthrough follows the Dashboard's **Guided demo** card. Each section says what to click and what to say.

## Before you start

**Do this the day before:**
1. Build the demo data with `python -m scripts.make_demo_db` (seed 42, 20 weeks, plans waiting on the alerts).
2. Keep `LLM_DEMO_MODE=true` so the AI steps replay from the cache.

**Do this 2 minutes before:**
1. If you're using the hosted app, open `/api/health` once to wake the free-tier backend.
2. Open the app in two browser windows side by side, the second one on the Alerts page. This shows the live updates later.

## 0:00 – 0:40 · The problem (Dashboard)

**Click:** nothing yet. Point at the three cards and the course table.

**Say:**
- "A driver training department has a yearly target for each course. This dashboard compares actual completions with the target, and forecasts where each course will be on 31 December."
- "The clock is simulated. We're in late May, and two courses are flagged as likely to miss their target."
- "The Guided demo card at the top is the whole loop in five steps."

## 0:40 – 1:20 · Step 1–2: advance and open an alert

**Click:**
1. **Simulation**: show the date and the **Next day**, **Next week** and **Next 4 weeks** buttons. You can click **Next week** to show the forecast and alerts updating live; the second window updates without refreshing.
2. **Alerts**, then the **First Aid** (or Fuel Efficiency) alert.

**Say:**
- "Every week the forecast is recomputed. When a course is likely to miss, an alert opens with the reason: a capacity gap, an attendance gap or a pool gap."
- "The alert shows the numbers behind it: the target, completions so far, the forecast and the chance of hitting the target."

## 1:20 – 2:40 · Step 3: generate plans (the GenAI core)

**Click:** **Generate plans** on the alert. If plans are already waiting from the demo database, open **How these were made** instead.

**Say:**
- "Here the LLM and plain code split the work. The AI strategist gets a short digest of counts only, never names, ids or nationality. It proposes five different strategies: which levers to pull, what to prioritise, and how to weigh the gap against fairness and the number of changes."
- "Each strategy goes to an OR-Tools CP-SAT solver, which decides exactly which driver goes to which session. Then an independent constraint checker re-checks every booking rule."
- "The strategist sees the solver's scores and may refine once. Then a Pareto ranking keeps the three best trade-offs, tagged for example 'Highest chance of hitting target', 'Fewest changes' and 'Fairest'."
- "Finally the explainer LLM writes the message you're reading. Every number and name in it is checked against a fact sheet; if the check fails, a template is used instead."

**Click:** **Step-by-step timeline** to show the run as a timeline: rounds, tokens, solver results, ranking, message.

## 2:40 – 3:20 · Step 4–5: approve and see the calendar

**Click:**
1. **Approve** on the rank-1 plan. The second window shows a toast and updates.
2. **Calendar**: the new sessions appear.

**Say:**
- "Nothing changes until a trainer approves. On approval the plan is checked again, because the schedule may have changed since it was made. If it no longer fits, it's refused with the reason."
- "Approved changes go into an outbox and sync to Google Calendar with a fixed event id, so no duplicates appear. Here it's in dry-run mode."

## 3:20 – 4:00 · Disruptions in plain English

**Click:** **Disruptions**, then type `Ahmed is off sick from next Sunday to Thursday`, then **Read message**. Then **Confirm and apply**.

**Say:**
- "Trainers can report a disruption the way they'd say it. A small LLM turns it into a structured event, and fuzzy matching in code maps 'Ahmed' to the real trainer record. When it's unsure, it asks the trainer to confirm."
- "Once confirmed, affected sessions are cancelled or moved, and the forecasts and alerts update."

## 4:00 – 4:40 · Responsible AI

**Click:** **Responsible AI**, then **Fairness**.

**Say:**
- "Every AI part is measured against a target: valid strategies, plans the checker refused (zero), grounded messages, and prompt leakage (zero ids, names or nationality in any prompt)."
- "Fairness compares each group's share of the extra burden (moves, inconvenient slots, rest days) with its share of the drivers who need the course, by shift, depot and nationality. Nationality is only used here, in code. It never reaches the AI."

## 4:40 – 5:00 · Results and close

**Show:** the results table in the README or `docs/evaluation.md`.

**Say:**
- "Over a full simulated year and five seeds, the v2 pipeline puts more courses on target than no replanning or a greedy planner. Every plan is valid, against 44% in our first version, at a fraction of the old token cost."
- "The design rule throughout: the AI decides what kind of plan to try and writes what people read; plain code decides who goes where, and a person approves."

## If something goes wrong

- **"API not connected" in the top bar:** the backend is asleep or restarting. Wait 30 to 60 seconds and reload.
- **Generate plans is slow:** without a cached run it calls the LLM live, which takes 20 to 60 seconds with the free tier's rate limits. Talk through the timeline while it runs.
- **No AI key or rate limit reached:** the app falls back to rule-based strategies and template messages. Say so: "this is the fallback path; the app never blocks on the AI."
