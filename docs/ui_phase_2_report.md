# UI-2 report: navigation, plain language and help

Goal: a manager can find their way and understand every word without training. Frontend only; no API change. The pages are not redesigned yet (UI-3 onwards); this phase changes their words, headers, links and the frame around them. The AI usage page file is unchanged (guard test passes).

![Home](images/ui_2/home.png)

## What changed

**One dictionary: `frontend/src/lib/wording.ts`.** Every user-facing term comes from here:

| Was | Now |
|---|---|
| Alert | Action needed (list), Problem (one) |
| capacity_gap / attendance_gap / pool_gap | Not enough seats / Drivers missing sessions / Running out of drivers to train |
| p_hit | Chance to hit target |
| Forecast | Expected by 31 Dec |
| High / medium / low risk, achieved | Behind / Watch / On track / Target met |
| Plan, approve, reject | Option, Use this option, Not this one |
| Strategy / spec, solver, checker | AI idea, scheduler, rule check |
| Enrollment, enroll | Booking, book |
| Disruption | Problem report |
| Burden, disparity ratio | Extra load on drivers, fair share (1.0 = fair) |
| Treatment / control | Got a reminder / No reminder (for comparison) |
| Simulated date | Today (demo date) |

Text that comes from the server is mapped by key too: AI check names and groups, activity history (who, what, on what), option status. `plain()` rewrites any leftover technical word in AI-written messages ("is forecast to reach" becomes "is expected to reach").

**Sidebar** (groups with icons): Today (Home, Action needed with a count, Report a problem with a count of reports waiting for a check), Plan (Schedule, Courses, People and rooms, Reminders), Trust (AI checks, Activity history, AI usage), Demo (Demo controls). Below 1280 px wide it shows icons only; a button in the top bar switches, and the choice is remembered. The current page has a teal background and a bar on its left.

**New addresses**, with every old one redirecting (id, query and `#section` kept):

| Old | New |
|---|---|
| `/alerts`, `/alerts/:id` | `/action-needed`, `/action-needed/:id` |
| `/disruptions` | `/report` |
| `/calendar` | `/schedule` |
| `/master-data` | `/people` |
| `/responsible-ai`, `/fairness` | `/ai-checks`, `/ai-checks?tab=fairness` |
| `/audit-log` | `/activity` |
| `/llm-usage` | `/ai-usage` |
| `/simulation` | `/demo` |

Responsible AI and Fairness are now two tabs of one **AI checks** page.

**Top bar**: logo and app name on the left; a pill "Today (demo): Thu 21 May 2026" that opens Demo controls; a small pulsing dot whose tooltip says "The page updates by itself. Connected to the server."; a Help button. When the server cannot be reached, a red banner says "Can't reach the server. Data may be out of date."

**Help panel**: what the app is (3 sentences), how a problem gets fixed (4-step picture), the 12 most important words, and "Show me around".

![Help panel](images/ui_2/help_panel.png)

**First-visit tour**: 5 one-sentence steps (Home, Action needed, an option card, Report a problem, Demo controls). The option step opens the most urgent problem that has options. Skip, Escape or Done stores `training-optimiser.tour.v1` in localStorage, so it shows once; "Show me around" starts it again.

![Tour on an option card](images/ui_2/tour_step_3_option.png)

**Page headers**: every page has one plain sentence saying what it is for and what to do there, for example Action needed: "Courses that are falling behind. Open one to see the AI's options and choose one."

**"How the AI made these"**: the technical detail behind a set of options (AI ideas, rounds, tokens, the step-by-step timeline) moved into `components/howAiMade/`. These sections may keep technical words but each one explains them with a HelpTip.

## How jargon is kept out

- `src/guards/plainLanguage.test.ts` (runs with `npm test`): scans every user-visible string in `src/` for the banned words (the 26 from UI-0 plus alert, disruption, forecast, master data, audit log, simulation, checker, high/medium risk, plan, approve, reject). Allowed: the AI usage page, the `howAiMade/` sections (which must contain a HelpTip), and "Plan" as a menu group name. It also checks that the dictionary itself is clean.
- `npm run jargon:live` (needs the app running): opens every page in Chrome and checks the text on screen, which also covers text from the server. Result now: **no banned words on screen**.
- `npm run jargon -- ui_jargon_after_ui2.md`: 12 strings left, all in the allowed `howAiMade/` sections (was 40 strings in 16 files before UI-2).

## Decisions
- **Plan, approve and reject are banned too.** I first left them out as ordinary English, but the option cards still said "Approve this plan", which contradicted the dictionary and the tour. The menu group "Plan" is the one exception.
- **Reject on a problem report became "Discard"**: "Not this one" only fits a choice between options.
- **Testing Library and jsdom were added** (dev only) for the sidebar, redirect and tour tests. A fake API (`src/test/fakeApi.tsx`) answers every request, so no test uses the network.
- **The screenshot script** (`npm run screenshots`) now uses the new addresses and skips the tour; `-- --ui2` takes the images in `docs/images/ui_2/`.

## Tests
- 143 frontend tests pass (112 before this phase): the plain-language guard (6), sidebar groups, counts, active item and collapse, top bar and offline banner (6), every old address plus 2 checks (14), tour shown once, skippable, Escape, restart (5). The AI usage guard passes. `npm run build` passes; lint shows no new warnings.

## Known gaps for later phases
- Pages still use some `indigo` links and buttons; they go when each page is redone.
- AI-written text is cleaned by `plain()` word swaps, which can read a little stiffly in rare sentences; the real fix is in the prompts (backend, not in scope).
