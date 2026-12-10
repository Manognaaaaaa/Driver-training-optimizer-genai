# Redesign report: Training Optimiser for managers (UI-1 to UI-7)

The first UI was built for the demo and spoke like an engineer: "plans", "alerts", "solver", "tokens", "Master data", "Audit log". The audit ([ui_audit.md](ui_audit.md)) looked at every page through the eyes of a training manager with no CS background, and set 6 tasks they must be able to do. UI-1 to UI-7 redesigned the frontend around those tasks.

- Frontend only: no backend, API or database change.
- The AI usage page is unchanged. A guard test (`src/guards/llmUsageFrozen.test.ts`) fails if it is touched.
- Phase reports: [UI-1 design system](ui_phase_1_report.md), [UI-2 navigation, plain language and help](ui_phase_2_report.md), [UI-3 Home](ui_phase_3_report.md), [UI-4 problem and decision flow](ui_phase_4_report.md), [UI-5 Report a problem, Schedule, Courses](ui_phase_5_report.md), [UI-6 People and rooms, trust and demo pages](ui_phase_6_report.md). UI-7 (polish, accessibility, this report) is summarised at the end.

## In numbers

| | Before | After |
|---|---|---|
| Technical words in the app's own text (`npm run jargon`) | **40 strings in 16 files** ([list](ui_jargon_before.md)) | **12 strings in 3 files** ([list](ui_jargon_after.md)), all inside the folded "How the AI made these" section, each with a help tip |
| Banned words on screen, including text from the server (`npm run jargon:live`) | not measured; the audit found "Read by groq, 1887 tokens", "Enrollment created × 41", "Planner run finished" and more | **0 on every page** |
| Serious or critical accessibility issues (`npm run a11y`, axe, WCAG 2.1 AA) | 38 when first measured in UI-7 | **0 on every page and open state** ([report](a11y_report.md)) |
| Layout jump while a page loads (cumulative layout shift) | not measured | 0 to 0.001 on every page (under 0.1 is good) |
| Frontend tests | 196 before UI-4 | **322** |

### The 6 manager tasks

| # | Task | Before (audit) | After (live check) |
|---|---|---|---|
| 1 | Say which courses are behind and why | Two answers on Home (an orange bar next to a green "On track" badge); the reason one click away | Home: each course card shows a status pill (On track or Behind, with an icon), progress, expected total and one plain reason. 0 clicks |
| 2 | Open the most urgent problem and pick the best fix | 3 clicks, but the 3 plans all said "0% → 0%" and "+48.4" | Home → **Choose an option** → **Use this option** on the Recommended card → confirm. 3 clicks, and the cards say "Best chance 5% → 99%", "Books 42 more drivers", "Changes are spread fairly" |
| 3 | Report "Trainer Ahmed is sick next Tuesday" | Under "Disruptions"; the card led with "Read by groq, 1887 tokens" | **Report a problem** → example or own words → **Read my message** → **Confirm and apply**. 3 clicks, about 10 seconds |
| 4 | Find next week's First Aid sessions | 4 to 5 clicks; an empty week gave no hint | **Schedule** → **First Aid** chip → "Next session …", **Go to that week**. 3 clicks |
| 5 | Add a new driver | "Master data", about 9 clicks plus typing; the employee code had to be invented | **People and rooms** → **Add driver** → name and nationality → **Save**. 4 clicks, 29 seconds; the code and date are filled in and the new driver opens |
| 6 | Say in one sentence whether the AI's options are fair | No sentence; a red "5 groups above 1.25" | **AI checks** → **Fairness**: "Is the extra load shared fairly?" answered in one sentence, with bars against a "fair" and a "too high" line, and "Nationality is never sent to the AI" |

The real test with 2 non-CS people is still to be run: see [Manager test results](#manager-test-results).

## Before and after, page by page

Before: first UI pass, 1440 x 900, Thu 21 May 2026 ([images/ui_before/](images/ui_before/)). After: the same demo date and data, after UI-7 ([images/ui_after/](images/ui_after/)). Made with `npm run screenshots` and `npm run screenshots -- --all`.

### Home (was Dashboard)
Before, the page had a grid of numbers and a table with a "Main problem" column. Now it greets you, says how many courses are behind, and shows "Needs your attention" with one button per item. Below that are a card per course with a plain reason, the year so far with a Today line, and this week's activity.

| Before | After |
|---|---|
| ![](images/ui_before/dashboard.png) | ![](images/ui_after/home.png) |

On a tablet (1024 wide) and a phone, the sidebar folds to icons and the cards stack:

| Tablet | Phone |
|---|---|
| ![](images/ui_after/home_tablet.png) | ![](images/ui_after/home_phone.png) |

### Action needed (was Alerts)
Before: a table of alerts with a status that could say "On track" on an open alert. Now: problem cards with a sentence, the chance to hit the target and one next step ("Choose an option", "Find options"), with chips for Waiting for you, In progress and Done.

| Before | After |
|---|---|
| ![](images/ui_before/alerts.png) | ![](images/ui_after/action_needed.png) |

### A problem (was Alert detail)
The decision page. Before: 3 look-alike plan cards of numbers, and 9 buttons. Now:
- a 4-step bar (Spotted, Options ready, You choose, Schedule updated)
- why the course is behind
- a checked message from the AI
- 3 option cards with "Best chance", "Fewest changes" or "Fairest", the chance before and after, what changes in plain lines, a fairness line and one filled button on the Recommended card

| Before | After |
|---|---|
| ![](images/ui_before/alert_detail.png) | ![](images/ui_after/problem.png) |

After an option is used, the page says what changed and links to it on the schedule:

| Before | After |
|---|---|
| ![](images/ui_before/alert_approved.png) | ![](images/ui_after/problem_approved.png) |

### Report a problem (was Disruptions)
Before, the page showed "Read by groq, 1887 tokens" and mixed the demo clock's events with yours in one table. Now:
- a "What happened?" box with example chips
- what the app understood, as sentence cards with icons
- choices as radio cards, and one **Confirm and apply** that says why it is off until everything is settled
- the history as a timeline

| Before | After |
|---|---|
| ![](images/ui_before/disruptions.png) | ![](images/ui_after/report_problem.png) |

### Schedule (was Calendar)
Sessions coloured by course with how full they are, course and depot chips, filters in the link, and a hint with a button when the week is empty.

| Before | After |
|---|---|
| ![](images/ui_before/calendar.png) | ![](images/ui_after/schedule.png) |

### Courses and a course
Course cards most urgent first (a table on request). Each course page has progress, the expected range and chance, the year chart with Today, the reasons with icons, upcoming sessions and the current problem.

| Before | After |
|---|---|
| ![](images/ui_before/courses.png) | ![](images/ui_after/courses.png) |
| ![](images/ui_before/course_detail.png) | ![](images/ui_after/course.png) |

### People and rooms (was Master data)
Tabs with icons, search and filter chips, avatars and shift pills, a profile drawer with "courses done this year", and a one-column Add driver form. That form fills in the next employee code and today's date and checks each field in plain words. Refused changes are plain sentences ("This trainer is already teaching at that time.").

| Before | After |
|---|---|
| ![](images/ui_before/master_data_drivers.png) | ![](images/ui_after/people.png) |
| ![](images/ui_before/master_data_trainers.png) | ![](images/ui_after/people_trainers.png) |
| ![](images/ui_before/master_data_rooms.png) | ![](images/ui_after/people_rooms.png) |
| ![](images/ui_before/master_data_courses.png) | ![](images/ui_after/people_courses.png) |
| ![](images/ui_before/master_data_sessions.png) | ![](images/ui_after/people_sessions.png) |

The Add driver form: ![](images/ui_after/people_add.png)

### Reminders
Before: an experiment report ("control", "95% range", "configured effect", tokens) and 360 rows. Now:
- one sentence with the result ("Drivers who got a reminder turned up 69% of the time, against 67% without…")
- a two-bar chart with a help tip for the uncertainty
- recent reminders as message bubbles with what happened (came, missed, upcoming)

| Before | After |
|---|---|
| ![](images/ui_before/reminders.png) | ![](images/ui_after/reminders.png) |

### AI checks (was Responsible AI) and Fairness
Before: 19 engineer metric cards. Now:
- **Scorecard:** 7 tiles with a traffic light, a plain title ("The AI never books someone who breaks a rule"), the number, the target, what it means and what to do. Technical names are only in folded details.
- **Fairness:** "Is the extra load shared fairly?" in one sentence, with bars against a fair and a too-high line.

| Before | After |
|---|---|
| ![](images/ui_before/responsible_ai.png) | ![](images/ui_after/ai_checks.png) |
| ![](images/ui_before/fairness.png) | ![](images/ui_after/fairness.png) |

### Activity history (was Audit log)
A timeline of sentences grouped by day, with who did it: You, The AI, The app or Demo clock. Who and What chips filter it, and a Table view keeps the old table and CSV export.

| Before | After |
|---|---|
| ![](images/ui_before/audit_log.png) | ![](images/ui_after/activity.png) |

### Demo controls (was Simulation)
A big Play / Pause, speed chips, Next day, Next week and Jump 4 weeks. There is also a Jan to Dec strip with today, and a plain Google Calendar card ("Practice mode, nothing is sent").

| Before | After |
|---|---|
| ![](images/ui_before/simulation.png) | ![](images/ui_after/demo.png) |

### AI usage (unchanged on purpose)
For the technical team. Only the shared menu and page frame around it changed.

| Before | After |
|---|---|
| ![](images/ui_before/llm_usage.png) | ![](images/ui_after/ai_usage.png) |

## What changed and why

| Problem found in the audit | What we did | Phase |
|---|---|---|
| Menu in system words ("Master data", "Audit log", "Disruptions") | A menu in 4 groups (Today, Plan, Trust, Demo) with manager words, counts on Action needed and Report a problem, a help panel and a guided tour | UI-2 |
| Everything looked the same, so nothing stood out | One design system: status colours with icons, course colours, cards, progress rings, chance meters, empty-state pictures | UI-1 |
| No single "what needs me now" | Home leads with the attention list and a sentence about the year | UI-3 |
| Picking a plan meant decoding numbers | Option cards with one recommendation, before-and-after chance, plain change lines and a fairness line | UI-4 |
| Reporting a problem showed plumbing | Sentence cards, radio choices, a reason when confirm is off | UI-5 |
| Adding a driver was a database form | The next code and today's date filled in, helper text, plain checks, and the new driver opened | UI-6 |
| Trust pages written for engineers | A 7-tile scorecard and a one-sentence fairness answer; technical detail folded away | UI-6 |
| Inconsistent states and formats | Every page: a header, skeletons, empty states with a next step, Try again on errors, toasts that say what happened, one percentage format | UI-7 |
| Not checked for keyboard or screen-reader use | axe on every page with all serious issues fixed; focus rings; keyboard-openable rows | UI-7 |

Two guards keep it that way:
- `src/guards/plainLanguage.test.ts` fails the build if a banned word (plan, approve, forecast, alert, solver, …) appears in the app's own text outside the folded technical section.
- `npm run jargon:live` reads what is actually on screen, including text from the server.

## UI-7: polish, accessibility and the manager test
- **Consistency:**
  - Try again on every failed load.
  - Failed actions in plain words (`lib/plainErrors.ts`).
  - Empty lists with a next step ("No drivers match", plus **Clear search and chips**).
  - A success message for every action, from one place (`lib/toasts.ts`), for example "Option used. 4 sessions and 48 bookings added."
  - Percentages without decimals unless under 10%, and "today", "yesterday", "3 days ago" for recent activity.
- **Responsive:**
  - Lighter padding on tablets and phones, and a readable maximum width at 1920.
  - Every form is one column, and tables scroll inside their card.
  - The sidebar folds to icons below 1280.
- **Accessibility:** `npm run a11y` runs axe on 24 pages and open states. Fixed:
  - progress rings without a name
  - menu badges and cards whose visible text was not in their name
  - scroll areas not reachable by keyboard
  - low-contrast green and grey text
  - links shown by colour only
  - unnamed calendar arrow icons
  - a misused attribute on table rows
- **Keyboard only** (found in the live check, which axe cannot see):
  - Tab used to leave an open dialog and reach the buttons behind it, so Enter could pick a different option from the one being confirmed. Dialogs and side panels now keep focus inside, and give it back to the button that opened them.
  - A **Skip to main content** link is the first thing Tab reaches. It saves about 20 presses past the menu.
  - Tasks 2 (choose an option) and 5 (add a driver) were done end to end with the keyboard alone, with a visible focus ring at every step.
- **Phones:** the top bar used to push the page 72 px wider than a phone screen. It now shows only the date and icons there, the labels stay readable by screen readers, and card headers wrap their filters below the title. No page scrolls sideways at 390, 1024, 1280, 1440 or 1920 px.
- **Faster feel:**
  - Discarding a report shows at once, and is put back if the server refuses.
  - Resting the pointer on (or tabbing to) a problem starts loading it, so the Problem page opens already filled.
  - Measured live: with the server slowed to 3.4 s, a discarded report showed as Discarded after 36 ms. A problem opened in 70 ms after hovering, with no new requests.
- **The manager test:** script and recording sheets in [manager_test.md](manager_test.md).

## Manager test results

To be filled in after the test with 2 people who do not work in IT. Script: [manager_test.md](manager_test.md).

| Task | Tester A time | A success | Tester B time | B success | Notes |
|---|---|---|---|---|---|
| 1. Which courses are behind and why | | | | | |
| 2. Pick the best fix for the most urgent problem | | | | | |
| 3. Report a sick trainer | | | | | |
| 4. Find next week's First Aid sessions | | | | | |
| 5. Add a new driver | | | | | |
| 6. Is the AI fair, in one sentence | | | | | |

What the testers said:

- Tester A:
- Tester B:

What we changed because of it:

-

## Left to do
- **Run the manager test** with 2 non-CS people and fill in the section above.
- **Backend items found during the redesign** (out of scope here):
  - The disruption parser read "Monday" as Fri 22 May (UI-5).
  - New drivers get a sample supervisor note written as if they had a work history (UI-6).
  - Some AI check links from the server still use old page addresses (`/alerts`, `/llm-usage`). They redirect correctly, but could be updated.
- **Small:** the chosen demo speed is not remembered after leaving Demo controls. The Schedule's colour legend repeats the chips.
- **The 12 technical strings** left in "How the AI made these" are there on purpose, for anyone who wants to see how the options were made. Each has a help tip.
