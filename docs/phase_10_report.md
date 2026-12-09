# Phase 10 report: personalised driver reminders (generative + measured)

Status: done.

Every simulated Saturday:
1. The app picks bookings in the coming week that look likely to be missed.
2. It splits them at random into two groups.
3. Half get a short personal reminder written by the AI, and the other half get nothing (control).

The Reminders page compares how often each group showed up, with a 95% range for the difference.

> **Important: the effect is a simulation assumption.** The simulator adds `REMINDER_EFFECT = 0.08` (8 percentage points) to a reminded driver's show-up chance for that session. The measured difference below recovers that assumption. It is **not** a measured real-world effect of reminders, and the numbers must not be read as evidence that reminders work.

## What was built

| File | What it does |
|---|---|
| `app/simulator/rules.py` | `REMINDER_EFFECT = 0.08`, `REMINDER_THRESHOLD = 0.75`, `REMINDER_HORIZON_DAYS = 7`, `REMINDER_BATCH_SIZE = 10`, `REMINDER_MAX_WORDS = 60` |
| `app/simulator/engine.py` | The Phase 2 hook `reminder_effect` now returns the effect only for a sent treatment reminder; `advance(..., llm_call, reminders)` and `on_week_end` run the weekly trial |
| `app/models/planning.py` | New nullable `Reminder` columns: `enrollment_id`, `predicted_show_up`, `source`, `llm_call_id`, `batch_week`, `sim_time` (added to an older database file at startup by `ensure_columns`) |
| `app/llm/reminders.py`, `prompts/reminders_v1.txt` | The writer: batches of 10, index keys, grounding check, template fallback |
| `app/llm/schemas.py` | `RemindersReply` |
| `app/services/reminders.py` | Selection, seeded split, the weekly run with its audit row, the summary maths and the list |
| `app/routers/reminders.py`, `schemas/reminders.py` | `GET /api/reminders/summary`, `GET /api/reminders` |
| `app/routers/sim.py` | `POST /api/sim/advance` passes the LLM call in, so reminders are written by the AI when a key is set |
| `scripts/reminders_eval.py` | Simulates N weeks on an in-memory database and prints the measured effect |
| `frontend/src/lib/reminders.ts`, `pages/RemindersPage.tsx` | Summary cards, the simulation-assumption note, weekly batches with tokens, and the reminder table |

## How it works

### Selection (code)
- **Candidates:** on Saturday night, booked seats in scheduled sessions starting in the next 7 days, not reminded before.
- **Risk test:** the app's own show-up model (`solver/showup.py`, learned from finished bookings this year) must predict below 0.75. The simulator's hidden probability is never used.
- **Split:** candidates are sorted by booking, shuffled with `day_rng(seed, saturday, "reminders")`, and split in half (an odd one goes to control). Same seed, same groups.
- **Storage:** both groups are stored in `reminders`. Control rows have empty text and status `control`.
- **First Saturday:** on 3 January nothing has finished yet, so every prediction sits at the 0.75 prior and nobody is picked. The trial starts on 10 January.

### Writer (LLM, task `reminders`, prompt `reminders_v1`, temperature 0.5)
- **Input per driver:**
  - first name, course, day, date (`15 March`), time (`14:00`), room and depot
  - shift, and whether the driver is on nights that week
  - the category of their latest earlier absence (health, family, transport, work, other) or null
- **Never sent:** nationality, database ids or employee codes. Each driver gets an index key 0..9 that code assigns.
- **Output:** `{"messages":[{"key", "text"}]}`. Keys are mapped back to the batch. Invented keys are ignored, and a repeated key is not trusted.
- **Grounding:** each message must contain the exact course, date and time strings and no other `HH:MM` time. It must be at most 60 words and contain no pressure words (review, warning, discipline, penalty, consequences, must, ...).
- **Fallback:** a message that fails, a missing key or a failed call gets a deterministic template for that driver, which always passes. There is no retry: the template is cheap and always correct.
- **Tone rules in the prompt:** friendly and short; a kind word about rest after a night shift; a gentle general line for a past absence category; never mention earlier absences or health details; no pressure or threats.

### Simulator effect
- `reminder_effect(db, enrollment)` returns `REMINDER_EFFECT` when a treatment reminder with status `sent` exists for that driver and session. Otherwise it returns 0.
- The engine adds it to the show-up probability (clamped as before).

### Measurement
- **Show-up rate per group:** attended / (attended + did not show). Bookings that haven't happened yet or were cancelled are left out.
- **Difference:** treatment minus control, with a 95% two-proportion z interval: `d ± 1.96 · sqrt(p1(1−p1)/n1 + p2(1−p2)/n2)`.
- **Weekly audit:** each Saturday writes one `reminders_sent` audit row with the counts, `llm_calls`, `failed_calls`, `tokens` and `tokens_per_batch`. The page shows these as "Weekly batches".

### Transactions
With an LLM, the weekly run commits before its first call: the router logs each call in its own session, and SQLite would otherwise wait on the open write. So an advance that crosses a Saturday with reminders commits at that Saturday as well as at the end.

## Results (8 simulated weeks, 1 Jan to 26 Feb 2026)

`python -m scripts.reminders_eval --seeds 42 1 2 3 4 5 6 7`. With no API key the template writer is used. The writer has no effect on the measurement, because the simulator only checks that a reminder was sent.

| Seed | Reminder: showed up | Control: showed up | Difference | 95% range |
|---|---|---|---|---|
| 42 | 58 / 80 = 72.5% | 55 / 82 = 67.1% | +5.4 points | −8.7 to +19.5 |
| 1 | 28 / 44 = 63.6% | 26 / 44 = 59.1% | +4.5 | −15.8 to +24.9 |
| 2 | 12 / 22 = 54.5% | 14 / 22 = 63.6% | −9.1 | −38.0 to +19.8 |
| 3 | 15 / 24 = 62.5% | 18 / 28 = 64.3% | −1.8 | −28.1 to +24.5 |
| 4 | 42 / 65 = 64.6% | 35 / 64 = 54.7% | +9.9 | −6.9 to +26.8 |
| 5 | 40 / 59 = 67.8% | 31 / 56 = 55.4% | +12.4 | −5.2 to +30.1 |
| 6 | 57 / 71 = 80.3% | 44 / 72 = 61.1% | +19.2 | +4.6 to +33.8 |
| 7 | 23 / 30 = 76.7% | 19 / 34 = 55.9% | +20.8 | −1.8 to +43.3 |
| **All pooled** | 395 finished | 402 finished | **+9.4 points** | **+2.8 to +16.0** |

**Reading it:**
- With seed 42 (the demo world), 8 weeks give about 80 finished bookings per group. The measured +5.4 points is close to the configured +8, and its range contains +8.
- The range also contains zero: one 8-week run is too small to prove an 8-point effect. With all 8 seeds pooled (about 400 per group) the range sits clearly above zero and is centred near +8, as it should be.
- The page says this in plain words under the difference.

## Tokens

- **Estimated size of one batch of 10 drivers:** about 1,100 input tokens (prompt and driver list) plus about 430 output tokens, roughly 1,500 per call.
- **Weekly cost:** the busiest week in the seed-42 run picked 60 bookings (30 reminders, 3 calls), about 4,500 tokens. A typical week needs 1 or 2 calls.
- **Logging:** each week's tokens are in the `reminders_sent` audit row and on the page. Calls that could not be made (for example no API key) are counted as `failed_calls`, not as calls.
- The live writer was not run on this machine (no Groq key). It was exercised only through `FakeLLMClient`, so the token figures are estimates (`app.llm.base.estimate_tokens`). With a key, the real counts appear on the page and in LLM usage.

## Rules kept
- **Rule 1:** the LLM only returns text. `services/reminders.py` stores it.
- **Rules 2 and 3:** no ids, employee codes or nationality in the prompt. Keys are batch indexes (tested).
- **Rule 6:** times come from the simulated clock.
- **Rule 7:** all tests use `FakeLLMClient`.
- **Rule 8:** calls go through the router.
- **Rule 9:** every batch is in `llm_calls`, and every week is in `audit_log`.
- **Rule 11:** the split uses the seeded `day_rng`.

## Tests
- `tests/test_reminder_hook.py`: the hook changes show-up only for a sent treatment reminder.
- `tests/test_reminder_writer.py`:
  - grounding catches a wrong time, a wrong date, a missing course, too many words and pressure words
  - shuffled, partial and repeated batch keys map back correctly
  - an unavailable LLM gives templates
  - the prompt has no ids, codes or nationality
- `tests/test_reminders_service.py`:
  - the control group never gets a message, and the LLM never sees a control driver
  - batches hold at most 10
  - the split is seeded and halves
  - nobody is reminded twice
  - the effect reaches `show_up_probability` for treatment only
  - failed calls are counted apart
- `tests/test_reminders_api.py`: the interval maths, an empty summary, and an advance through the API with the fake LLM followed by summary and list checks.
- **Totals:** backend 396 passed; frontend 40 passed, including `src/lib/reminders.test.ts`.

**One existing change:** `scripts/solver_eval.build_world` (used by the Phase 6 and 7 tests and evaluations) now advances with `reminders=False`. With the reminder effect switched on, the seed-42 world gained enough attendance that the Hazmat alert those tests rely on no longer opened.

## How to check it (PowerShell)

```powershell
cd backend
.venv\Scripts\Activate.ps1
pytest -q
python -m scripts.reminders_eval --seeds 42 1 2 3 4 5 6 7
uvicorn app.main:app --reload
# in the app: Simulation -> reset with seed 42 -> advance 28 days twice -> open Reminders
```
