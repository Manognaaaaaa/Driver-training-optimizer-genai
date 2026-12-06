# Phase 8 report: disruption parser

Status: done.

Phase 8 lets a trainer report a disruption in plain English. The AI reads the message into structured events. Plain code matches the names to records and shows exactly what would change. Nothing changes until the trainer confirms. The simulator's own disruptions now go through the same apply code, so a cancelled session looks the same whichever way it happened.

## What was built

| File | What it does |
|---|---|
| `app/llm/schemas.py` | `ParsedEvent` and `ParsedDisruption` (1 to 3 events). Blank names become null, a missing end date copies the start, and reversed dates are swapped |
| `app/llm/prompts/disruption_parser_v1.txt` | The system prompt: event types, rules and 4 examples that are not from the test set |
| `app/llm/disruption_parser.py` | `parse_text`: one `parser` call at temperature 0, cached, low reasoning effort. If the AI is unavailable it returns `failed` and points to the manual form |
| `app/services/resolver.py` | rapidfuzz matching, room short forms, affected sessions and bookings, and the preview text |
| `app/services/disruption_apply.py` | `apply_events`: the single apply path for typed and simulator disruptions |
| `app/services/disruptions.py` | Parse and store, the manual form, confirm, reject and the history view |
| `app/routers/disruptions.py` | `POST /parse`, `POST /manual`, `POST /{id}/confirm`, `POST /{id}/reject`, `GET /` with filters, `GET /{id}` |
| `models/scheduling.py` | New table `resource_blocks`: a trainer away or a room closed on a date range |
| `services/constraints.py`, `services/sessions.py` | New checker codes `TRAINER_UNAVAILABLE` and `ROOM_CLOSED`. Manual session creation refuses a blocked trainer or room |
| `services/alerts.py` | `recompute_courses`: one forecast, then a refresh of every course touched, then one commit |
| `simulator/engine.py` | Simulator disruptions are stored in the same shape and applied through `apply_events` |
| `frontend/src/pages/DisruptionsPage.tsx`, `components/disruptions/*`, `lib/disruptions.ts` | The page: "Describe what happened", the preview cards with pickers, Confirm and Reject, the manual form tab, and the history |
| `scripts/parser_eval.py`, `scripts/_live.py` | The live evaluation on the 60 labelled messages. `_live.py` holds the Groq budget wait that `strategist_smoke` also uses |

## How it works

1. **Read.** `POST /api/disruptions/parse` stores a `disruption_events` row first, then makes one LLM call. The prompt holds:
   - today's sim date and weekday
   - a 5-week calendar, Sunday to Saturday, so "Monday next week" comes out exact
   - the names of the 12 trainers, 4 rooms and 6 courses

   It never holds driver names, employee codes, ids or nationality (rules 2 and 3). The list of trainers lets the AI tell "Nadeem Malik off" (a driver) from "Layla is off" (a trainer). The trainer's own message is the only free text sent.
2. **Match.** The resolver uses rapidfuzz `WRatio`:
   - **Resolved:** a score of at least 90 that leads the next candidate by at least 10, or an exact name or short form that fits one record.
   - **Needs confirmation:** a score of 70 to 90, or a tie. The top 3 candidates are offered. A driver's candidate shows the employee code, depot and shift.
   - **Unresolved:** below 70.

   It also has two special rules:
   - **People** match on a first name alone, at 95. "Ahmed" finds the one trainer called Ahmed. For drivers it asks, because three drivers have Ahmed in their name.
   - **Rooms** get short forms built from the depot and the room's own word: "Quoz A", "AQ B" and "Jebel Ali training".
3. **Preview.** For each event the resolver lists:
   - the affected sessions, which are only scheduled sessions after sim now, filtered by morning, afternoon or evening if given
   - their booking counts
   - an effect sentence
   - warnings, for past dates and for sessions inside the 48-hour lead time

   A cancellation that matches several sessions asks which one. The row is stored as `parsed` (everything matched) or `needs_confirmation`.
4. **Confirm.** The trainer's picks are added and everything is resolved again against the current data. Then `apply_events` runs in one transaction:
   - it cancels the sessions and their bookings
   - for a driver, it adds an absence and cancels that driver's bookings in range
   - for a trainer or room, it writes a block
   - it writes audit rows with actor `trainer`

   Then `recompute_courses` refreshes the alert of every course touched. Confirm returns 409 while a planner run is active, and 409 `unresolved` while an event still needs a pick or a skip.
5. **Reject** closes the row and changes nothing.

**Blocks.** Cancelling a sick trainer's sessions is not enough, because a Phase 9 plan could book the same trainer that week. The block feeds the checker's new codes. The solver's candidates come from the same rules (`trainer_can_run`, `room_can_host`), so they skip blocked slots too.

**Audit rows:**
- `disruption_parsed` (agent)
- `disruption_parse_failed` (system)
- `disruption_reported` (trainer, manual form)
- `disruption_confirmed`, `disruption_applied` and `disruption_rejected` (trainer)
- `disruption_applied` (simulator)
- the alert changes from the recompute (system)

## Live check in the browser (dev database, Thu 21 May)

- **"Ahmed is off sick from next Sunday to Wednesday"** was read by Groq (1,848 tokens) as Trainer Ahmed Saleh, Sun 24 May to Wed 27 May. That is right, but Ahmed has no sessions until 17 June, so the card showed 0 sessions. I rejected it.
- **"John is off sick next Sunday, and Layla can't make it on the 31st morning"** gave two events (1,962 tokens):
  - John Mathew on Sun 24 May: 1 session, 12 bookings
  - Layla Karim on the morning of Sun 31 May: 1 session, 10 bookings
- **After Confirm:**
  - both sessions and their 22 bookings were cancelled
  - two blocks were written (one for the morning only)
  - the calendar showed the 24 May session greyed out
  - the Hazmat Awareness alert went from a projected 102 to 99.9, and its chance to hit the target from 77% to 67%
  - no console errors

## Evaluation

`python -m scripts.parser_eval` on Groq (`gpt-oss-20b`, prompt `disruption_parser_v1`). The full table is in `docs/parser_eval.md`.

| Metric | All 60 messages (70 events) | 10 hard messages |
|---|---|---|
| Event type accuracy | 100% | 100% |
| Date accuracy (start and end exact) | 100% | 100% |
| Entity match accuracy | 100% (target 90%) | 100% |
| Needs confirmation rate | 0% | 0% |
| Wrong auto-resolve rate | 0% (target 0) | 0% |
| Session found (cancellations) | 16 of 16 | 4 of 4 |
| Tokens per message | 1,749 mean | 1,825 mean |
| Latency, live calls | 0.9 s p50, 1.0 s p95 | 0.9 s p50, 1.5 s p95 |

**The hard messages covered:**
- a first name only ("Layla")
- a misspelling ("Danel Joseph")
- loose room names ("Quoz A", "AQ B", "Jebel Ali training")
- relative dates ("Thursday next week", "Sunday in 3 weeks")

All were matched and resolved without asking. The 3 messages from a trial run came from the cache, which is why the report names "cache" as a provider. The full run took about 20 minutes, because it waited for Groq's limit of 8,000 tokens a minute.

**Why the score is a ceiling.** The 60 messages were written by an LLM from labels, so they are cleaner than real typing. The calendar block and the trainer list in the prompt make dates and the trainer-or-driver split easy. Real messages with shared driver first names or vague dates will more often reach the "Did you mean" pickers. The resolver tests cover those paths.

## Checks

| Check | Result |
|---|---|
| `pytest -q` with the network blocked | 347 passed (45 new) |
| Parser with FakeLLMClient | Valid reply, dates swapped, bad JSON twice gives `failed`, AI unavailable gives `failed` with the manual-form message. The prompt holds today, the calendar and every trainer, and no driver name, employee code, "nationality" or id key |
| Resolver | Clean matches, first name, one-letter misspelling, close driver names give 3 candidates, unknown is unresolved, loose room names, one or several sessions, only future sessions, past-date warning |
| Apply | The right sessions and bookings are cancelled and nothing else, blocks are written, the alert is recomputed, a driver absence touches only that driver, two events in one message, reject changes nothing (same data hash), 409 while unresolved and during a planner run |
| Checker | `TRAINER_UNAVAILABLE` and `ROOM_CLOSED` each have a failing and a passing case. The simulator test checks blocks and the new payload shape |
| Frontend | `vitest` 30 passed (9 new). `tsc`, lint (no new warnings) and build are clean |

## Changes from the plan

- **An exact name always resolves.** "Al Quoz Room B" scored 92 against "Al Quoz Room A", which is less than the 10-point lead, so an exact name asked for confirmation. An exact name or short form that fits exactly one record now resolves.
- **The simulator test data changed shape.** Simulator rows now store `{"events": [...]}`, the session date and part of the day instead of `start`, and their sim time. The history view still reads the older rows.
- **The browser check used John Mathew.** On the dev database Ahmed Saleh has no sessions in that week, so a second message showed the full flow.
- **`recompute_courses`** (one forecast for all touched courses) is used instead of calling `recompute_course` once per course.

## Notes for later phases

- **Phase 9.** The checker refuses blocked trainers and rooms, and the solver never proposes them. An alert in `plans_ready` keeps its plans after a disruption, so `check_plan` must run again before applying (it already does).
- **Phase 11.** A confirmed disruption cancels sessions, which should queue calendar deletes. `apply_events` is the one place to add that.
- **Phase 13.** `parser_eval` and `docs/parser_eval.md` feed the evaluation.
