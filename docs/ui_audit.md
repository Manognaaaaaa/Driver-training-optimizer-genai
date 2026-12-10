# UI audit for the redesign (UI-0)

The new target user is a **manager or trainer with no CS background**. This audit looks at every page through their eyes: what they came to do, what gets in the way, and what is worth keeping. It is the baseline for UI-1 to UI-7. The earlier audit (first UI pass, for the demo) is in [ui_audit_pass1.md](ui_audit_pass1.md).

Scope of the redesign: frontend only, no backend or API change. The LLM usage page does not change (guarded by `src/guards/llmUsageFrozen.test.ts`).

## How it was made

PowerShell, from the repository root. A separate database file is used, so `training.db` is untouched.

```powershell
cd backend
$env:DATABASE_URL="sqlite:///./ui_demo.db"; python -m scripts.make_demo_db    # seed 42, 20 weeks, real LLM for the plans
$env:DATABASE_URL="sqlite:///./ui_demo.db"; uvicorn app.main:app             # http://localhost:8000
```

```powershell
cd frontend
npm run dev                  # http://localhost:5173, in its own window
npm run screenshots          # -> docs/images/ui_before/ (1440 x 900, full page)
npm run jargon               # -> docs/ui_jargon_before.md
```

- Before the shots, the top Fuel Efficiency plan was approved (`POST /api/alerts/2/plans/18/approve`), so there is one alert with plans ready (First Aid) and one approved alert (Fuel Efficiency). Sim date: **Thu 21 May 2026**.
- The screenshot script typed "Trainer Ahmed is sick next Tuesday" on the Disruptions page and clicked **Read message**, so one parsed disruption is waiting. It never confirms anything.
- Every page loaded in 1.2 to 1.4 s (Disruptions 3.5 s including the parser call, LLM usage 4.8 s while it pings providers). **Speed is not the problem; clarity is.**
- Screenshots: [images/ui_before/](images/ui_before/). Jargon list: [ui_jargon_before.md](ui_jargon_before.md) (40 strings in 16 files).

**What the jargon scan cannot see.** It reads `frontend/src/`. Text that comes from the API is not in it, and some of it is jargon on screen: "Read by groq, 1887 tokens" on a disruption, "Enrollment created × 41", "Planner run finished", "Calendar outbox" in the audit log, and the AI's strategy names under "How these were made". The per-page notes below include those.

## Top 15 problems for a first-time manager

Ranked by how much each one stops a manager from doing their job, worst first.

| # | Page | Problem | Kind |
|---|---|---|---|
| 1 | Alert detail | **Picking a plan means decoding numbers.** Each card shows 6 rows plus a trade-off sentence: "+48.4 extra completions" (a decimal of people), "Chance of hitting target 0% → 0%" on all three First Aid plans, "Fairness: at most 35 changes in one shift or depot" and "a fairness gap of 35". Nothing says in plain words "pick this one because…". A manager cannot tell which plan is best or why any is worth approving. | too many numbers, jargon |
| 2 | Fairness | **The page answers "is it fair?" with a red alarm.** One approved plan gives "Groups above 1.25: **5**" in red, a full-width red bar "5.04x" for rotating shift, and "Above 1.25" badges. The reason (night and rotating drivers' bookings count as "rest day", by design) is in small print at the bottom. "Burden", "ratio", "pool share" are not manager words. A manager will say "the AI is unfair", which is not what the data shows. | jargon, unclear verdict |
| 3 | Responsible AI | **19 metric cards written for engineers**: "Strategy specs that pass the schema", "Specs replaced in the refine round", "Parser entity match accuracy (labelled set)", "Solver vs constraint checker", "LLM calls answered from the cache", "Tokens per alert", plus `docs/parser_eval.md (disruption_parser_v1)` under two cards. "15 of 19 metrics on target" is the only line a manager can use, and it does not say whether that is good. | jargon, wall of cards |
| 4 | Alert detail, Alerts | **Contradictory status.** The approved Fuel Efficiency alert is headed "Fuel Efficiency likely to miss its target" while its own badge, and the Alerts list, say "On track". On the Alerts list a row can be "On track" and still an open alert. On the Dashboard, Fuel Efficiency has an orange "behind pace" bar next to a green "On track" badge. A manager cannot tell if something is wrong. | confusing |
| 5 | Alert detail | **Too many actions, look-alike buttons.** 3 × "Approve this plan", 3 × "Reject", "Reject all", "Make new plans", "Show all 60 changes" × 3, "Open the course", "How these were made". Only the first Approve is filled, but the others are the same size and shape. | look-alike buttons |
| 6 | Alert detail | **Engine room on the decision page.** "Make new plans" explains "the AI suggests five strategies, a solver turns each into exact bookings…"; "How these were made" opens Round 1 / Round 2, strategies, weight bars and token counts. "Made by the simple fill-the-seats method, not the solver" sits on a plan card. "About this alert" at the bottom repeats the message at the top. | jargon, wall of text |
| 7 | Calendar | **"Next week's First Aid sessions" ends on an empty grid.** After filtering to First Aid and pressing →, the week of 24 May is blank (the next session is Tue 2 Jun) and nothing says "No First Aid sessions this week. Next one: Tue 2 Jun". The grid runs 08:00 to 22:00 with mostly empty rows. | unclear next step |
| 8 | Whole app | **"Simulated" everywhere.** The top bar says "Simulated date", the Audit log column is "Sim time", the Calendar's "This week" hint says "Go to the simulated date", and Simulation (Play, Next 4 weeks, Reset…) sits in the main menu under "Demo". A manager does not know which "today" is real. | jargon |
| 9 | Dashboard | **The same six courses three times.** Course health cards, then three stat cards, then an "All courses" table (with "pace 100", "156 to 181", "Very unlikely"), then the fleet chart, then the Guided demo. The Courses page repeats the same table again. The one useful block, "Needs your attention", is good but is followed by a wall of numbers. | too many numbers |
| 10 | Reminders | **An A/B experiment report, not a reminders page.** "No reminder (control)", "95% range −7.7 to +11.5 points", "Configured effect +8.0 points", "Tokens per call", 12-row batch table, then 360 rows that each stack session, time and "Expected show-up 71.7%" in tiny grey text. A manager wants: "who is likely to miss a session, and did we remind them?" | jargon, wall of rows |
| 11 | Navigation | **Menu labels are system words.** "Master data", "Audit log", "LLM usage", "Responsible AI", groups "AI and checks" and "Demo". To add a driver you must know that drivers live in "Master data". There is no "Report a problem" entry: reporting a sick trainer lives under "Disruptions". | jargon, unclear next step |
| 12 | Disruptions | **The check card shows plumbing.** "Typed · Read by groq, 1887 tokens · Reported Thu 21 May", a grey "Trainer away" tag, "Skip this event". The useful sentence ("Ahmed Saleh cannot be given new sessions Tue 26 May. Cancels 0 sessions and 0 bookings.") is there but not the headline. The History table mixes the simulator's events with the user's own. | jargon |
| 13 | Master data | **Adding a driver is a form for a database.** 6 required fields with no help: you must invent the next employee code (D0301) yourself, type a nationality in free text, and pick a hire date in a dd/mm/yyyy picker. The table is 300 rows of monospace codes in pages of 20. | unclear next step, dull |
| 14 | Audit log | **A system log, not a history.** Actors "Agent", "System", "Trainer"; actions "Enrollment created × 41", "Planner run finished", "Alert status changed" (twice in a row with no difference shown), "Calendar outbox"; filters "Who / What / On". A manager wants "what changed this week and who did it". | jargon |
| 15 | Whole app | **Everything looks the same, so nothing stands out.** Every page is white cards with small grey uppercase headers and 12 px grey captions ("Very unlikely", "pace 54", "Target: at least 95% · based on 16"). There are no icons, no illustrations, no empty-state pictures, and colour is used only for badges. Important things (a high-risk course, a waiting decision) look like everything else. | dull, tiny labels |

## The manager test: clicks needed today

The 6 tasks from `prompts/FRONTEND_UX_PROMPTS.md`, done on the demo database from the Dashboard. A "click" is a mouse click; typing is listed separately.

| # | Task | Path today | Clicks | What gets in the way |
|---|---|---|---|---|
| 1 | Say which courses are behind and why | Dashboard: "Course health" shows First Aid "High risk"; the table's "Main problem" says "Not enough seats". For the full reason, click First Aid → "Why" card. | 0 to 1 | Fuel Efficiency shows an orange behind-pace bar and a green "On track" badge, so "which courses are behind?" has two answers. "Why" is one short phrase on the Dashboard; the real explanation is a click away. |
| 2 | Open the most urgent problem and approve the best fix | Dashboard → **Review plans** → **Approve this plan** (first card) → **Approve and apply** in the dialog. | 3 | The clicks are few; the decision is the problem. All three plans say "0% → 0%", "+48.4" etc. (top 15, #1). The only hint that the first plan is best is one sentence above the cards. |
| 3 | Report "Trainer Ahmed is sick next Tuesday" and confirm it | Sidebar **Disruptions** → click the message box → type the sentence → **Read message** → wait about 3 s → **Confirm and apply**. | 4 + typing | Nothing on the Dashboard says "report a problem", and "Disruptions" is not a word a manager would look for. The check card leads with "Read by groq, 1887 tokens". (It did find Ahmed Saleh and Tue 26 May correctly.) |
| 4 | Find next week's First Aid sessions on the schedule | Sidebar **Calendar** → Course dropdown → **First Aid** → **›** (next week). The week is empty; one more **›** to find Tue 2 Jun. | 4 to 5 | No "nothing this week, next one is…" message. Faster route (Courses → First Aid → "Upcoming sessions", 2 clicks) is not discoverable from the Calendar. |
| 5 | Add a new driver | Sidebar **Master data** → **New driver** → fill employee code, full name, depot, shift, hire date (date picker), nationality → **Save**. | about 9 + typing | "Master data" is not where a manager looks for "drivers". The employee code has to be invented. The new driver lands somewhere in a 300-row table sorted by code. |
| 6 | Explain in one sentence whether the AI's plans are fair | Sidebar **Fairness** (or **Responsible AI** → Fairness "Off target" → Details). | 1 | No sentence to repeat. The page shows "5 groups above 1.25" in red and a 5.04x red bar, from **one** approved plan. The honest answer ("the only approved plan put its rest-day bookings on rotating-shift drivers; nationality is never given to the AI") has to be pieced together from the footnote. |

## Per page

Each page: **who** uses it, **what for**, what is **confusing**, what looks **dull**, and what to **keep**.

### Dashboard ([shot](images/ui_before/dashboard.png))
- **Who / what for:** a manager or trainer, first thing in the day: "is anything wrong, and what do I do about it?"
- **Confusing:** after "Needs your attention" come 6 course cards, 3 stat cards, the "All courses" table, a fleet chart and the Guided demo: the same facts up to three times. The table's "pace 100", "156 to 181" (an unexplained 90 % range) and "Chance 0 %" with no hint of what to do. Orange bar + "On track" for Fuel Efficiency. "Fleet completion 43 %… 38 % of the year's working days have passed" is two percentages to compare in your head. The Guided demo is a tutorial for the course demo, not for a manager.
- **Dull:** six identical white cards with tiny sparklines; the only colour is the badges. The attention item is a plain row with a thin red bar.
- **Keep:** "Needs your attention" first, with one button per item ("Review plans"). Course cards linking to the course. "Most urgent first" ordering. "Updated just now".

### Courses ([shot](images/ui_before/courses.png))
- **Who / what for:** someone checking one course's progress.
- **Confusing:** it is the Dashboard's table again. "Recompute now" (primary-looking outline button at the top right) means nothing to a manager, and the description talks about "forecasts refresh every simulated week". The footnote sends you to Master data to change a target.
- **Dull:** a single table on an empty page.
- **Keep:** the progress bar with a pace marker, "Very likely / Very unlikely" words under the percentage, sorted by urgency.

### Course detail ([shot](images/ui_before/course_detail.png))
- **Who / what for:** "why is First Aid behind and what is coming up?"
- **Confusing:** "Forecast for 31 Dec 168, 90 % range 156 to 181", "Show-up 82 %, 72 % across all courses", "Left this year 132 seats: 12 booked, 120 free. 234 eligible drivers still to do it" are four numbers in four different units. The chart legend has four series including "Forecast range (90 %)". The Alert card is mostly empty.
- **Dull:** 11 rows of "0 / 12" seats with an empty grey bar.
- **Keep:** the "Why" card ("Main problem: Not enough seats" + plain reasons): it is the best-written text in the app. The chart against target pace. Upcoming sessions with seat bars, click for roster.

### Master data, five tabs ([drivers](images/ui_before/master_data_drivers.png), [trainers](images/ui_before/master_data_trainers.png), [rooms](images/ui_before/master_data_rooms.png), [courses](images/ui_before/master_data_courses.png), [sessions](images/ui_before/master_data_sessions.png))
- **Who / what for:** an admin or manager adding or fixing a driver, trainer, room, course target or session.
- **Confusing:** the page name. New driver form needs a self-made employee code and a free-text nationality. Hire dates with weekdays ("Fri 24 May 2019"). The chosen tab is not in the URL. The Sessions tab overlaps with the Calendar.
- **Dull:** dense tables, monospace codes, every row has a green "Active" badge (300 times), so the badge carries no information.
- **Keep:** search by name or code, filters, one "New …" primary button per tab, every change logged.

### Calendar, week view ([shot](images/ui_before/calendar.png))
- **Who / what for:** "what is on, and where?"
- **Confusing:** opens on the sim week, which had 2 sessions; empty weeks give no message. The legend ("Under half full / Half full or more / Full / Cancelled") uses outline colours that are hard to tell apart. Session blocks truncate the room ("Jebel Ali Training Room …") and do not show the trainer.
- **Dull:** a 15-hour grid that is mostly white; pale green blocks.
- **Keep:** course and depot filters, UK dates, Week / Month switch, "New session" as the single primary button, click a session for its roster.

### Alerts ([shot](images/ui_before/alerts.png))
- **Who / what for:** "what problems are open?"
- **Confusing:** the Risk column says "On track" for an approved alert, next to a status "Approved". "Age 11 weeks". "Quick view" link and a clickable row do the same thing. The description explains the forecast engine ("update every simulated week and close themselves after two weeks back on track").
- **Dull:** a two-row table on an empty page.
- **Keep:** filter "Not resolved" by default, plans-ready first, risk badges.

### Alert detail with plans ([shot](images/ui_before/alert_detail.png)) and approved ([shot](images/ui_before/alert_approved.png))
- **Who / what for:** the decision page: "which fix do I approve?"
- **Confusing:** see top 15 #1, #4, #5, #6. Also: decimals of drivers ("+48.4", "+14.6"); all three Fuel plans show the same "+14.6" with different chances (5 % → 99 / 54 / 72 %), which reads like an error; "Fewest changes · Also: Fairest" on one card; "Book Jahid Uddin (D0006) into First Aid…" lines are fine but there are 60 of them.
- **Dull:** three tall identical cards; the numbers are the only thing to look at.
- **Keep:** the stepper (Detected → Planning → Plans ready → Approved) with a one-line hint; the AI message first with "Written by AI, checked against the data"; plan titles by trade-off ("Highest chance of hitting target", "Fewest changes"); plan actions written as sentences; the confirm dialog before applying; the green result banner with before → after numbers and "See these sessions in the calendar".

### Disruptions, with one parsed message ([shot](images/ui_before/disruptions.png))
- **Who / what for:** "a trainer is sick / a room is closed; fix the schedule."
- **Confusing:** the page name; "Read by groq, 1887 tokens"; "Skip this event"; the "Trainer away" tag in grey; the History table mixes the simulator's events (most rows) with the user's own; "Any source" filter.
- **Dull:** the result reads like a log row; no picture of what changes (which sessions, which drivers).
- **Keep:** a plain-English box with three "Try:" examples; the AI reads it and the app finds the right trainer; "Nothing changes until you confirm"; one primary "Confirm and apply" next to "Reject"; the manual form tab as a fallback.

### Reminders ([shot](images/ui_before/reminders.png))
- **Who / what for:** a trainer checking that drivers likely to miss a session got a nudge, and whether it helps.
- **Confusing:** top 15 #10. "Control", "Measured difference +1.9 points (95 % range −7.7 to +11.5 points)", "Configured effect: +8.0 points", "Tokens per call", "Expected show-up 71.7 %". The yellow note says the effect is a simulation assumption, which is honest but tells a manager the page is not about their drivers.
- **Dull:** a very long page: a 12-row batch table, then 20 tall rows per page out of 360.
- **Keep:** the three summary cards (reminded vs not reminded show-up), the reminder text shown in full, the honest yellow note (reworded), outcome badges.

### Responsible AI ([shot](images/ui_before/responsible_ai.png))
- **Who / what for:** a manager or auditor asking "can we trust the AI?" Today it reads as a developer dashboard.
- **Confusing:** top 15 #3. Section names "Strategist agent", "Solver vs constraint checker", "Disruption parser", "Privacy (prompt leakage)", "LLM reliability". "Calls by provider: groq 4, gemini 3. By task: strategist 4, explainer 2, parser 1." Red "Off target" on reminders written by AI 0 % (they all used the template) with no next step.
- **Dull:** 19 near-identical cards with a coloured left border.
- **Keep:** the "15 of 19 metrics on target · 1 close · 3 off target" summary line; "Green means on target, amber close, red off target"; the privacy facts (no IDs or nationality reach a prompt), which are exactly what a manager wants to know, in plainer words.

### Fairness ([shot](images/ui_before/fairness.png))
- **Who / what for:** "are the AI's plans fair to every group of drivers?"
- **Confusing:** top 15 #2. "Plans checked 1, 13 burden points in total", "Highest ratio 5.04x", the 1.0 and 1.25 lines on the chart are unlabelled, "Share of drivers needing the course / Share of the burden / Ratio". A single approved plan is not enough to judge, and the page does not say so. Nationality groups are listed in the red stat card.
- **Dull:** one huge red bar; most of the chart is empty.
- **Keep:** by shift / depot / nationality tabs; the per-plan table with moves, outside preferred slot, rest day; "Nationality is never given to the AI. It is only used here, in code, after a plan is made."

### Audit log ([shot](images/ui_before/audit_log.png))
- **Who / what for:** a manager or auditor: "who changed what, and when?"
- **Confusing:** top 15 #14. "Sim time" column; "Details" opens raw key-values.
- **Dull:** grey badges and bold system phrases; nothing groups the rows by event ("Plan approved: 3 sessions and 41 bookings added").
- **Keep:** runs of identical rows collapse ("× 41", "Show all 41"); links to the alert, run or disruption; filters; Export CSV.

### LLM usage ([shot](images/ui_before/llm_usage.png))
- **Frozen.** Not audited for change and not in the jargon scan. It stays exactly as it is.
- **Note for later phases:** the page renders the shared `components/ui` pieces (Card, Table, Badge, Button, PageHeader). If UI-1 restyles those, this page will look different even though its file does not change. Decide in UI-1 whether that is acceptable, or give the page a frozen copy of today's components.

### Simulation ([shot](images/ui_before/simulation.png))
- **Who / what for:** the person running the course demo, not a manager. It moves the clock.
- **Confusing:** it is in the main menu, so a manager may press **Play** or **Reset…**. "Day 141 of the year, data set 42". The Google Calendar card ("Dry run: changes are logged here but not sent to Google: sending to Google Calendar is switched off in the settings", "Sync now", "0 waiting · 3 done") belongs with settings, not with the clock.
- **Dull:** a second copy of the course progress table.
- **Keep:** big clear date, one primary "Play", "Reset…" separated in red, the speed in words ("1 day every 3 s").

## Across the app

- **Keep:** one `PageHeader` per page, one primary button per screen (mostly), plain-English errors (`friendlyMessage()`), toasts after actions, "Updated just now" and flashing rows on live changes, UK dates from `lib/format.ts`, focus outlines and AA link colours from the first UI pass, the badge colour map in `components/ui/Badge.tsx`.
- **Words to replace** (from the scan and the screens): strategy, solver, round 1/2, burden, ratio, control, tokens, API (top bar "API connected"), sim / simulated, enrollment, entity, schema, spec, grounded, LLM, agent, cache, master data, audit log, disruption.
- **Numbers:** show fewer, round people to whole numbers, say what a number means for the decision (for example "closes about a quarter of the gap" rather than "+48.4") instead of ranges and decimals.
- **Look:** add icons for pages and statuses, a clear hierarchy (one big answer per card), friendlier empty states, and colour beyond badges.
