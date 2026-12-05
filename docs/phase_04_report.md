# Phase 4 report: tracking and forecast

Status: done.

Phase 4 adds the "detect" step of the pipeline. For every course the app now shows:
- the target against actual completions
- a year-end forecast with a 90% range
- the chance of hitting the target (`p_hit`)
- a risk level and the main reason for any shortfall

Every simulated Saturday a forecast snapshot is stored for each course, and alerts open, update or close themselves.

## Design note

### Services

| File | What it does |
|---|---|
| `services/tracking.py` | Facts only. For each course it holds: target, attended, completed sessions, target pace, future booked and free seats, eligible drivers left, and a weekly history of show-ups and filled seats. It also builds the weekly cumulative series for charts. |
| `services/forecasting.py` | The math. EWMA, shrinkage, the projection, risk, shortfall type and reasons. All pure functions, plus `forecast_all(db, now)`. |
| `services/alerts.py` | `on_week_end` (snapshots and alerts), `apply_forecast`, `recompute_course` (the Phase 8 hook) and `recompute_all` |
| `services/tracking_views.py` | Read models for the API |

All the numbers live in `simulator/rules.py` under "forecast and alerts". `working_days(year)` moved there from the seed, so the seed and the pace use the same calendar.

### Forecast

- **Target pace.** Pace is weighted by working days (Sunday to Thursday), because sessions only run on those days. Pace = target × working days passed / working days in the year.
- **Show-up rate.** For each past week, take the share of finished bookings where the driver attended. Average the weeks with an EWMA (alpha 0.3), then shrink toward the fleet rate. The fleet rate counts as 20 bookings, so a course with few bookings stays close to the fleet.
- **Fill rate.** The same method, applied to the booked share of seats in sessions held that week.
- **Projection.** Projected = attended + booked seats × show-up + free seats × fill × show-up.
- **Range.** The variance has two parts:
  - Each future seat is one Bernoulli trial, so it adds p(1 − p).
  - The show-up and fill rates are uncertain too. The spread of the weekly rates gives their variance, times (1 / weeks seen + 1 / weeks left). The delta method adds (booked + free × fill)² × Var(show) + (free × show)² × Var(fill).

  The 90% range is the normal approximation. `p_hit` = P(final ≥ target), with a continuity correction.
- **Pool cap.** No more than attended + eligible drivers left can finish. When the seat formula goes past the cap, the projection sits on the cap and the range keeps its width below it. If the cap is under the target, `p_hit` is 0.
- **Risk.** The checks run in this order:
  1. `achieved`: attended ≥ target
  2. `insufficient_data`: fewer than 3 sessions have finished
  3. `high`: p_hit < 0.5
  4. `medium`: p_hit of 0.8 or below
  5. `low`: otherwise
- **Shortfall type** (medium and high only). The first match wins:
  1. `pool_gap`: drivers left < gap, or the forecast is held at the pool cap. More seats would not help, so this is checked first.
  2. `capacity_gap`: seats left < gap
  3. `attendance_gap`: otherwise
- **Reasons.** A list of codes with numbers, for example `{"code": "low_show_up", "value": 0.5, "fleet": 0.72}`. The codes are: `behind_pace`, `ahead_of_pace`, `seats_short`, `pool_short`, `pool_tight` (at the pool cap and at risk), `low_show_up`, `low_fill`, `projected_short`, `few_sessions` and `achieved`. The UI turns each one into a sentence (`lib/reasons.ts`).

**Decision: a hard pool cap, not a smooth one.** I also tried a smooth version, where free seats reach fewer new drivers as the pool shrinks. It under-forecast healthy courses badly: Defensive Driving came out at 216 when the real result was 283, so it looked at risk when it was not. That happened because the simulator never books a driver who has already completed the course, so seats keep reaching new drivers until the pool runs out. The hard cap matches that, so I kept it.

### Alerts

- **One active alert per course.** Active means any status except `resolved`.
- **Open.** An alert opens when the risk is medium or high and the course has no active alert.
- **Update.** Alerts in `open`, `rejected` or `no_valid_plans` take the new risk, shortfall and numbers. Nothing is written when nothing changed.
- **Locked alerts.** Alerts in `planning`, `plans_ready` or `approved` are never overwritten. If the projection moves by 10% of the target or the risk level changes, the alert gets `details.stale = true` and the new numbers go under `details.latest`.
- **Auto-resolve.** This happens only in the weekly run, after 2 snapshots in a row are `low` or `achieved`. It never happens in `planning` or `plans_ready`.
- **Manual recompute.** `POST /api/tracking/recompute`, and later disruptions, update alerts but never write a snapshot. That way a manual run never counts as one of the 2 weeks.
- **Audit.** Every alert change writes an `audit_log` row with actor `system`: `alert_opened`, `alert_updated`, `alert_marked_stale`, `alert_stale_updated` or `alert_auto_resolved`.
- **Dates.** `opened_at`, `updated_at` and `resolved_at` use sim time.

### API

| Route | Returns |
|---|---|
| `GET /api/tracking/summary` | Fleet totals, completion against the share of working days passed, courses by risk, open alerts, and the fleet weekly series |
| `GET /api/tracking/courses` | One row per course with the forecast, most urgent first |
| `GET /api/tracking/courses/{id}` | The row, plus reasons, the weekly series, snapshots, upcoming sessions and the alert |
| `POST /api/tracking/recompute` | Recomputes now and returns the rows |
| `GET /api/alerts?status&risk_level&course_id&active`, `GET /api/alerts/{id}` | Alerts with the course name |

The tracking endpoints compute live at sim now, so they always match the data. Snapshots are kept as history.

### Frontend

- **Dashboard.** It has three cards: courses at risk, fleet completion against working days passed, and open alerts. Below them is a course table with a progress bar and a pace tick, the forecast and its range, the chance to hit the target, a risk badge and the main problem. A fleet chart shows completions against the target pace.
- **Courses** (`/courses`). The same table, plus a "Recompute now" button.
- **Course detail** (`/courses/:id`, not in the sidebar). It shows:
  - four tiles
  - a cumulative chart with the target pace and a forecast band that fans out to 31 Dec
  - the main problem and the reasons in plain English
  - the alert and its link
  - upcoming sessions with fill bars, which open the session drawer
- **Alerts.** Filters for status and risk, a "Numbers changed" badge for stale alerts, and a drawer with the numbers and reasons. The `?id=` URL opens a specific alert. Planning buttons come in Phase 7.
- **Wording.** Risk labels are written for a trainer: "High risk", "On track", "Target met", "Too early to tell". Shortfall types read "Not enough seats", "Low show-up" and "Not enough drivers left".

## Backtest

`python -m scripts.forecast_backtest --seeds 42 1 2` writes `docs/forecast_backtest.md`. It forecasts at weeks 10, 20, 30 and 40 and checks each forecast against the real year-end count.

| | Pipeline | Run-rate | Linear trend |
|---|---|---|---|
| Mean absolute error | **9.2** | 19.3 | 19.8 |

- **Accuracy.** The pipeline has about half the error of run-rate, and it gets better every checkpoint (13.8 at week 10, 3.8 at week 40). It also calls "will the course hit its target" correctly 94% of the time.
- **Coverage.** The 90% range contains the real result 86% of the time. The first version counted only the chance in each seat and covered 68%. After you approved it, I added the uncertainty in the show-up and fill rates. That widened the range and left the forecast itself, and so the error, unchanged.
- **Per course.** Run-rate beats the pipeline on First Aid and Fuel Efficiency. On those two courses the pipeline expects every future session to run, but disruptions cancel some. That is a bias in the forecast, not only in the range, so a wider range cannot fix it. Phase 8 brings disruptions into the app, and the forecast can then count the sessions they cancel.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 158 passed (43 new) |
| `npm run test` | 16 passed (8 new: reasons, risk and chart band) |
| `npm run build` | Passes |
| Browser, dev DB reset to seed 42, advanced 20 weeks to Thu 21 May | All the steps below worked as expected |

Steps checked in the browser:
- **Dashboard.** It shows 3 of 6 courses at risk and 3 open alerts.
  - First Aid: high risk, "Not enough seats", forecast 171 (158 to 183).
  - Fuel Efficiency: high risk, "Low show-up", forecast 107 (90 to 124).
  - Hazmat Awareness: medium risk, "Not enough drivers left", forecast 102 (92 to 102), 77% chance. The reason reads "Only 66 eligible drivers are left for 62 completions still needed, so almost all of them must finish."
  - Defensive Driving, Customer Service and EV Handling are on track.
- **Course detail for First Aid.** The band chart shows. The reasons read: behind pace (61 against 100), only 132 seats left for 199 still needed, and a forecast of 171 against the target of 260.
- **Alerts.** Both alerts are listed, and the drawer opens from the course page link.
- **Recompute.** It shows the success toast.
- **Data.** The dev DB has 120 snapshots over 20 weeks. Audit rows with actor `system` include `alert_opened` for First Aid and Fuel Efficiency from the weekly runs, `alert_updated` rows, and an `alert_opened` for Hazmat Awareness from the recompute after the range change.
- **Console.** No errors from these pages.

## Notes for later phases

- **Phase 5 and 6.** `CourseFacts` already has seats, pool and show-up numbers that the impact digest can reuse. They are counts only, with no names or IDs.
- **Phase 7.** Planning starts from an alert. Set its status to `planning` so the weekly forecast stops overwriting it. Check `details.stale` before showing plans.
- **Phase 8.** Call `alerts.recompute_course(db, course_id)` after a disruption is applied.
- **Hazmat Awareness** (the pool_gap scenario) shows as medium risk at week 20 on seed 42, with a 77% chance. The wider range caught it. Before that it showed as "On track" with 84%. Its forecast sits on the pool cap, so the shortfall type is `pool_gap`, not `attendance_gap`. On seed 42 it ended the year at 100 against a target of 98, so "tight but possible" is the right call.
