# Phase 2 report: Synthetic data and simulator

Status: done.

Phase 2 creates a reproducible year of training data and a simulated clock that moves through it. The data is built so each later phase has real problems to solve: one course with too few seats, one with poor attendance, one with too small a driver pool, and three that are on track.

## Design note

### Seeded data (`rules.py`, `scenarios.py`, `seed.py`)

- Every constant lives in `app/simulator/rules.py`: depots, rooms, shifts, courses and their eligibility, show-up rates, and absence and disruption rates.
- `python -m app.simulator.seed --seed 42 --reset` builds:
  - 3 depots, 4 rooms, 6 courses with yearly targets, and 12 trainers. Each trainer is qualified for 2 to 4 courses, and every course has at least 3 trainers.
  - 300 drivers (45% day, 30% night, 25% rotating) with made-up names, employee codes `D0001` and up, depots and hire dates. About 3% are inactive.
  - The year's session calendar on the slot grid (Sunday to Thursday at 09:00, 14:00 or 18:00), with a qualified, free trainer and a free room that fits, and no trainer over 5 sessions a week.
  - Bookings for the first 3 weeks, and `sim_state` at 1 Jan 2026 00:00.
- `--reset` clears every table except `llm_calls` and `llm_cache`.
- `data_hash(db)` is a sha256 over every row, leaving out wall-clock `created_at` and `updated_at`. The same seed always gives the same hash.

**Scenarios.** Each course has a session plan that creates its scenario:

| Course | Scenario | How |
|---|---|---|
| Defensive Driving, Customer Service, EV Handling | healthy | Enough sessions at mixed times |
| First Aid | capacity_gap | 18 sessions give about 204 seats for a target of 260 |
| Fuel Efficiency | attendance_gap | Open to night and rotating drivers only, with 80% of sessions at 09:00 |
| Hazmat Awareness | pool_gap | Jebel Ali drivers only (about 102 active), with a target of 98 |

**Legacy booking policy (decided before coding).** The seed and the weekly booking run book the way a busy person would by hand. They check capacity, an active driver, not absent, at most one session a day, not already booked in the course and not already completed. They do not check the two shift rules (on shift during the session, and night-shift drivers before 12:00). That gap is what makes the attendance gap real. The Phase 5 checker and the solver enforce the full rules on every new plan.

### Clock and engine (`clock.py`, `engine.py`)

- `get_sim_now(db)` is "now" everywhere in the app (CLAUDE.md rule 6).
- `advance(db, days)` runs one day at a time. Each day has its own `random.Random(f"{seed}:{date}:{purpose}")`, so 7 days twice gives exactly the same data as 14 days once. A test checks this.
- Each day, in order:
  1. Random disruptions in the next 14 days: a trainer absent for 1 to 5 days, a room closed for 1 to 3 days, or one session cancelled. Each is stored in `disruption_events` (source `simulator`, status `applied`), and the affected sessions and bookings are cancelled.
  2. New driver absences of 1 to 5 days. The reason comes from `absence_reasons.json`.
  3. Sessions that ended that day are completed, and each booking becomes attended or no-show. An absent driver is always a no-show. Otherwise the chance of attending is the base rate for the shift (day 0.88, rotating 0.80, night 0.70), minus 0.25 if the session overlaps the driver's shift, minus 0.20 for a night-shift driver before 12:00, plus a fixed per-driver effect, weekly noise, and `reminder_effect()`. The result is clipped to 0.02 to 0.99.
  4. On Saturday, the legacy policy fills free seats for the next 3 weeks. Then `on_week_end()` runs.
- `reminder_effect()` returns 0 until Phase 10, and `on_week_end()` does nothing until Phase 4.
- Audit rows use actor `simulator`. There is one row per completed session, disruption, absence, weekly booking run, seed, reset and advance. There is no row per booking, which would add thousands of rows a year and say nothing more.

### API and UI

| Endpoint | What it does |
|---|---|
| `GET /api/sim/state` | `{now, seed, year, day_of_year}`. Returns 409 `sim_not_seeded` before the first seed. |
| `POST /api/sim/advance` | `{days}` from 1 to 28 |
| `POST /api/sim/reset` | `{seed}`. Reseeds and goes back to 1 January. |
| `GET /api/sim/progress` | Per course: target, attended, booked ahead, completion and the expected share by today |

Validation errors now return `{"detail", "code": "validation_error"}`, following the CLAUDE.md error convention.

The Simulation page has Next day, Next week, Next 4 weeks and Reset (with a confirmation step). It shows what the last step did and a progress bar per course, with a marker for where the course would be if completions were spread evenly. The top bar shows the sim date, for example `Thu 1 Jan 2026`. Advance and reset refresh every query on the page.

### LLM text (`llm_text.py`)

`python -m app.simulator.llm_text --seed 42` runs after the seed. It writes three files to `backend/data/generated/`, which are committed so seeding never needs an LLM:

| File | Items | What the LLM writes | What code decides |
|---|---|---|---|
| `absence_reasons.json` | 60 | Reason text and category | Batches, dedupe |
| `driver_notes.json` | 40 | One-line note | Profile: shift, depot and years of service only |
| `disruption_messages.json` | 60 | The message text | Every fact and the label (structured events in the Phase 8 shape), 10 hard cases, 10 two-fact cases |

- Every call goes through the router with task `synth` and `cache_policy="use"`. Each batch has its own `sample_nonce`, and `--fresh` adds a new one so cached replies aren't reused.
- Every reply is validated with a schema in `app/llm/schemas.py`. Then every item goes through a leak check: an employee-code pattern, the word "id", or a nationality word. Failing or duplicate items are asked for again, up to 4 extra calls.
- The LLM is never given nationality, employee codes or database IDs. A test checks every prompt for these.
- The CLI waits 20 seconds after each live call, to stay inside Groq's 8K tokens per minute for `gpt-oss-120b`.

## What changed during the phase

- **Relative dates in the parser set.** On the first live run, the LLM chose its own relative words and some were wrong. For example, it wrote "tomorrow (Thu 12 Mar)" when the set's "today" is Sun 1 Mar, and "this coming Thursday" for 12 Mar. Labels come from code, so those messages contradicted their labels. Prompt `synth_disruptions_v2` now tells the LLM to copy dates as given. For the relative-date hard cases, code writes the exact phrase, for example "Thursday next week". All 10 hard cases were checked by hand after the rerun.
- **Plain punctuation.** gpt-oss used Unicode non-breaking hyphens and curly quotes. Generated text is now converted to plain ASCII.
- **Fuel Efficiency sessions** went from 22 to 18, so its gap shows up clearly in a full-year run.

## Results

From `docs/synthetic_data_report.md` (seed 42, 26 weeks):

- Show-up at 09:00 is 50% for night drivers and 60% for day drivers, against 65% and 89% at 14:00.
- First Aid has 204 seats for a target of 260. Fuel Efficiency attends at 54% against 73% for the other courses. Hazmat needs 96% of its pool of 102. All three healthy courses are ahead of the 50% expected.

From `docs/synthetic_text_report.md`:

- 60 absence reasons, 40 driver notes and 60 disruption messages. No items were rejected by the leak check.
- Distinct bigram ratio: 0.94 for absence reasons, 0.77 for driver notes and 0.45 for disruption messages. The last is lower because dates and names now repeat as given.
- First run: 13 calls (Groq 11, Gemini 2 after the Groq budget filled). The rerun used the cache for absence reasons and notes. All `synth` calls so far: 28 attempts, about 11K tokens in and 21K out.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 88 passed |
| `python -m app.simulator.seed --seed 42 --reset` | 158 sessions, 106 bookings |
| `python -m app.simulator.llm_text --seed 42` | 60 / 40 / 60 items written |
| `python -m app.simulator.report` | All four scenarios show up |
| Simulation page | Next week and Next 4 weeks move the date and the top bar. Progress rises. Reset returns to 1 Jan. |
| LLM usage page | Shows the `synth` calls |
| `npm run build` | Passes |

## Notes for later phases

- Phase 4: put the weekly forecast in `engine.on_week_end(db, sim_now)`.
- Phase 5: the legacy policy ignores the two shift rules on purpose. Don't "fix" it in the engine. The checker and the solver are where those rules apply.
- Phase 8: `disruption_messages.json` is the parser test set. Each item has `today` (2026-03-01), `hard`, `two_facts` and `events`, with the fields `event_type, trainer_name, room_name, course_name, driver_name, start_date, end_date, time_of_day`. Hard cases include misspelled names, first names only, informal room names and relative dates.
- Phase 10: set the reminder effect in `engine.reminder_effect()`, which is 0 for now (`rules.REMINDER_EFFECT`).
- Absence reasons are picked with `rng.choice`, so changing the number of reasons in `absence_reasons.json` changes the random draws that follow. Regenerating the file therefore changes the simulated data for the same seed.
- After pulling this branch, run `python -m app.simulator.seed --seed 42 --reset` once to fill the dev database.
