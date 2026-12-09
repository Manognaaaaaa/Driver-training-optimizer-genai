# UI audit

An audit of every page before the frontend improvement pass, to decide what to fix first.

**How it was made:**
- `python -m scripts.make_demo_db` (seed 42, 20 weeks, real LLM): two alerts with AI plans, First Aid and Fuel Efficiency. The Fuel Efficiency plan was approved during the audit, so the screenshots show both an alert with plans ready and an approved one.
- `npm run screenshots -- before` (Playwright, installed Chrome, 1440 × 900, full page; Dashboard and Alert detail again at 1280). Files are in [images/before/](images/before/).
- Every page loaded in about 1.3 s with no error messages. The API answers in about 0.2 s. **Speed is not a problem; clarity is.**

**Ranking:** 1 = hurts the demo most. Tags: **confusing**, **cluttered**, **inconsistent**, **slow**, **broken**.

## Top 10 across the app

| # | Page | Problem | Tag |
|---|---|---|---|
| 1 | Dashboard | Nothing says what needs doing now. The first thing on screen is a 5-step "Guided demo" (a tutorial), then numbers. The two alerts waiting for a decision are one link inside a stat card. | confusing |
| 2 | Alert detail | No sense of where the alert is in its life (detected → planning → plans ready → approved). The facts about the alert come **after** the plans, and repeat the AI message. | confusing |
| 3 | Alert detail | Four primary buttons on one screen: an "Approve" on each plan card, plus "Generate again". Nothing tells you which plan to look at first. | inconsistent |
| 4 | Alert detail | A plan's changes are hidden behind "Show the 60 changes". The card shows a headline sentence, then a trade-off sentence, then the same numbers again. | cluttered |
| 5 | Alert detail | All three First Aid plans show "Chance of hitting target 0% → 0%" while adding 20 to 48 completions. Without a word of explanation this reads as "the plans do nothing". | confusing |
| 6 | Alert detail | After approval, the result is a toast that disappears, plus one green sentence. There is no link to the sessions that changed. | confusing |
| 7 | Sidebar | 12 links in one flat list, in no clear order (Courses, Master data, Calendar, Alerts…). No counts, so you can't see that two alerts are waiting. | confusing |
| 8 | README | It shows four screenshots (`docs/images/dashboard.jpg`, `alerts.jpg`, `disruptions.jpg`, `fairness.jpg`) that do not exist in the repository, so GitHub shows broken images. | broken |
| 9 | Calendar | US dates ("May 17 – 23, 2026", "Sun 5/17") on a page where everything else reads "Sun 11 Jan". FullCalendar's dark toolbar buttons look like a different app. | inconsistent |
| 10 | Audit log | Every simulated time reads "00:00", because simulated events have no time of day. Approving one plan adds 48 identical "Enrollment created" rows, which bury what happened. | confusing, cluttered |

## Per page

### Dashboard ([before](images/before/dashboard.png), [1280](images/before/dashboard_1280.png))
1. **No "needs your attention".** Two alerts are waiting for a decision, but the page leads with the Guided demo. Once you know the app, that tutorial takes the most valuable space. **confusing**
2. **The stat cards do not lead anywhere.** "Open alerts 2" is plain text; only "See all alerts" below it is a link. "Courses at risk 1 of 6" is not clickable. **confusing**
3. **The course table hides the story.** The course code under each name (FA, DD…) adds noise. There is no trend per course: you have to open each course to see its chart. **cluttered**
4. **Numbers are left aligned** in the table ("168", "0%"), so they are hard to compare. **inconsistent**
5. The page description repeats the sim date that the top bar already shows. **cluttered**

### Alert detail ([before](images/before/alert_detail.png), [1280](images/before/alert_detail_1280.png))
1. **No status stepper.** The status shows only as two small badges ("High risk", "Plans ready") in a card below the plans. **confusing**
2. **Order:** message → plans → facts → "Plan generation". The facts card repeats the AI message's numbers and comes too late to help. **confusing**
3. **Four primary buttons** (3 × Approve, Generate again). **inconsistent**
4. **Plan cards:** the tag sits in a small badge while the headline is the title. A "Simple fill" badge is unexplained. Numbers sit in a 2 × 2 grid followed by a full-width "Fairness" row, which is hard to compare across cards. Changes are hidden. **cluttered**
5. **"0% → 0%"** with no explanation (see top 10, #5). **confusing**
6. **The "Template" badge** on the AI message gives no hint why the AI text was not used (it failed the grounding check). **confusing**
7. "How these were made" is already collapsed (good). The "Plan generation" card above it is long text with a primary button. **cluttered**
8. After approval there is no result summary and no calendar link (top 10, #6). **confusing**

### Alerts ([before](images/before/alerts.png))
1. The status column shows "Plans ready" and "Needs a decision" together; they mean nearly the same thing. **cluttered**
2. "Quick view" is a link in every row, but the whole row is also clickable. That is two actions that look alike. **confusing**
3. The age reads "11 weeks" for an alert opened on 1 Mar. A date would be clearer. **confusing**
4. The pagination bar shows for 2 rows. **cluttered**
5. Numbers are left aligned ("168 of 260"). **inconsistent**

### Disruptions ([before](images/before/disruptions.png))
1. The primary "Read message" button is pale when the box is empty. It reads as broken rather than "type first". **confusing**
2. Simulator disruptions show "00:00" as their reported time (no time of day). **confusing**
3. There is no clear "waiting for you" state: the history filter defaults to every status, so waiting items mix with applied ones. **confusing**

### Course detail ([before](images/before/course_detail.png))
1. Good overall: clear stat cards, chart and reasons.
2. The "Alert" card is mostly empty space with one badge and a link. **cluttered**
3. The seats column mixes a bar with "0 / 12", right aligned, while other tables are left aligned. **inconsistent**

### Calendar ([before](images/before/calendar.png))
1. US date formats in the title and day headers (top 10, #9). **inconsistent**
2. It opens on the week of the sim date, which often has few sessions (2 here). There is no "go to the sessions this plan added". **confusing**
3. FullCalendar's default dark buttons and grey "Sim today" do not match the app's buttons. **inconsistent**
4. "New session" is the primary button, which is fine.

### Master data ([drivers](images/before/master_data_drivers.png), [trainers](images/before/master_data_trainers.png), [rooms](images/before/master_data_rooms.png), [courses](images/before/master_data_courses.png), [sessions](images/before/master_data_sessions.png))
1. Tidy and consistent. Employee codes are monospace and other codes are not; that is fine.
2. Hire dates show the weekday ("Fri 24 May 2019"), which is noise for a hire date. **cluttered**
3. The chosen tab is not in the URL, so a refresh goes back to Drivers. **confusing**

### Simulation ([before](images/before/simulation.png))
1. Six buttons in a row with "Play" as primary. "Reset" sits right next to "Next 4 weeks", and a reset destroys data. **confusing**
2. The Google Calendar card shows a developer setting name, `CALENDAR_SYNC_ENABLED is false`. **confusing**
3. Numbers are right aligned here, which is good. It is the only table that does this consistently.

### Fairness ([before](images/before/fairness.png))
1. Red bars for every group above 1.25 make the page look like an error state, even when the reason is by design (the night-shift rest-day rule). **confusing**
2. Ratio and share columns are left aligned. **inconsistent**
3. The "Plans" table header wraps onto two lines at 1440 px. **cluttered**

### Responsible AI ([before](images/before/responsible_ai.png))
1. A long page of 19 cards. The summary "9 of 19 metrics on target" is good, but nothing links from an off-target metric to what to do. **cluttered**
2. Badges wrap onto two lines ("Off / target", "No data / yet"). **inconsistent**
3. The footer points to `docs/responsible_ai.md`, a developer file. **confusing**

### Audit log ([before](images/before/audit_log.png))
1. Every time is "00:00" (top 10, #10). **confusing**
2. 48 near-identical rows for one approval. **cluttered**
3. Actor badge colours clash with the rest of the app: "Trainer" is green, the colour used for "On track" and "Applied" elsewhere. **inconsistent**

### LLM usage ([before](images/before/llm_usage.png))
1. A spinner, "Checking AI services...", fills the top of the page while every provider is pinged. The rest of the page is ready underneath. **slow**
2. Task names are raw ("explainer", "strategist"); service and model names are fine for this page. **inconsistent**
3. Numbers are right aligned, which is good.

### Reminders ([before](images/before/reminders.png))
1. Very long: a 12-row batch table, then 20 tall rows. Each row stacks session, time and expected show-up in small grey text. **cluttered**
2. "Not happened yet" badges wrap onto two lines. **inconsistent**
3. The useful summary (three stat cards and the honest yellow note) is good and should stay at the top.

## Across the app (consistency, feedback, accessibility)
- **Headers:** every page uses `PageHeader`, which is good. But back links ("All alerts", "All courses") sit above the header on some pages and are missing on others.
- **Buttons:** pages with more than one primary button are Alert detail (4) and Disruptions when a card is open. Pages with none are Alerts and Courses.
- **Badge colours:** "success green" means On track, Applied, Attended, Trainer (actor) and AI-written. "Accent indigo" means Plans ready, Approved, Reminder and Agent. The same colour carries several unrelated meanings.
- **Dates:** almost all use `lib/format.ts` (good). The exceptions are the Calendar (FullCalendar's own format) and simulated times that print "00:00".
- **Numbers in tables:** right aligned on Simulation and LLM usage only.
- **Feedback:** most actions show a toast. Buttons do not show a loading state (they only get disabled), so a slow approve looks frozen. Error text comes from the API's `detail`, which is plain English, but no single place makes sure of that.
- **Live updates:** the top bar says "Live", but nothing on the page shows that something just changed.
- **Responsiveness:** at 1280 px everything fits. Tables already scroll inside their card (the shared `Table`).
- **Accessibility:** buttons have focus rings, but links, tabs and table rows that act as links do not show a visible focus. Grey 400 text (hints, "Not happened yet") is below AA contrast on white. The status dots in the top bar have text next to them, which is good.

## Fix order (from the plan)
1. Main flow: Dashboard "Needs your attention" and course cards, the Alert detail stepper and plan cards, a result banner with a calendar link.
2. Consistency: headers, spacing, one primary button, one badge colour map, dates, right-aligned numbers.
3. Feedback: loading buttons, toasts, plain-English errors.
4. Navigation: sidebar groups and count badges.
5. Live feel: "Updated just now" and a 2 s row highlight.
6. Responsiveness at 1280 and 1440.
7. Accessibility: focus, contrast, labels.

*After:* filled in once the fixes are built (screenshots in [images/after/](images/after/)).
