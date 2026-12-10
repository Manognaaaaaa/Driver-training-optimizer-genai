# UI-3 report: Home dashboard

Goal: in 5 seconds a manager knows "are we OK, and what do I need to do?" Frontend only, existing endpoints only. The AI usage page is unchanged (guard test passes).

![Home](images/ui_after/home.png)

## What changed

Home now reads top to bottom as one answer, with no big-number tiles left (the limit was 4).

1. **Greeting strip.** "Good morning" (from the demo time), the demo date, and one sentence built in the frontend by `homeSummary()` in `lib/home.ts`, for example "2 of 6 courses are behind. 2 need your decision." It covers no problems ("All 6 courses are on track. Nothing needs you right now."), one, and many (behind and to watch, decisions, reports to check, no workable option), with singular and plural right.
   - The old Guided demo card is now a **slim banner** with the 5 steps as numbered chips. Done steps get a tick and the next step is filled. The × hides it, which is remembered (`training-optimiser.demoBanner.v1`). Help has a new **Show the demo steps** button to bring it back.
2. **Needs your attention** (the main section). The order is: options ready, then problem reports waiting for a check, then problems where no option worked (new), then problems with no options yet. Each row has the course colour dot, a status pill, one sentence ("First Aid is behind. 3 options ready. Choose one."), the expected total, and one button (**Choose an option**, **Check report**, **Try again**, **Find options**). Only the first button is filled. The option count shares its cache with the problem page, so opening the problem is instant. When nothing waits, a small picture says "All clear. Nothing needs you right now."
3. **How each course is doing.** Cards, 3 per row on desktop, most urgent first. Each card has the course colour on its left edge, a progress ring (done against target), a status pill (On track, Watch, Behind, Target met), "Expected by 31 Dec: 128 of 140", a sparkline in the status colour, and **one** reason line from `topReason()` in `lib/reasons.ts`. That line picks the reason that matches the course's shortfall, for example "Drivers are missing sessions: 59% turn up, 72% usual". Clicking a card opens the course.
4. **The year so far.** One chart of completions against the target pace, a labelled **Today** line, and a shaded likely range to 31 Dec, with a one-line "How to read it" caption.
5. **This week.** The last 7 demo days from the activity history: options chosen, problem reports applied, reminders sent and sessions added, as plain sentences with icons and "2 days ago". Sessions added by a chosen option are counted in that option's sentence, not twice.

**Removed from Home:** the 3 stat cards, the "All courses" table (it is still on the Courses page) and the big Guided demo card (`components/tracking/GuidedDemo.tsx` deleted).

**Phone width:** buttons drop under their sentence, the demo chips get their own line, and "Updated just now" is hidden.

## Decisions
- **The all-courses likely range adds up the per-course ranges.** The API has no all-courses range, and the phase is frontend only. Adding the low ends and the high ends gives a slightly wider band than the true one. That is safe for a shaded "likely" area, and the caption does not claim a percentage.
- **"This week" uses four small calls** to `GET /api/audit?action=…&from=…&to=…` (one per action) instead of one big unfiltered call. An option approval writes one row per booking (about 40), which would crowd out everything else in a single call.
- **The sidebar counts are unchanged.** Problems with no workable option are listed on Home but not added to the "Action needed" count. That count is a separate decision.
- **Screenshots:** `npm run screenshots -- --home` shoots only Home. The full run types a message into Report a problem, which calls the AI and adds a report to the database. That isn't needed for this phase.

## How to run (PowerShell)

```powershell
cd backend
uvicorn app.main:app                         # http://localhost:8000, on a demo database (see docs/ui_audit.md)
cd ..\frontend
npm run dev                                  # http://localhost:5173
npm test                                     # unit, page and guard tests
npm run build
npm run screenshots -- --home                # -> docs/images/ui_after/home.png
npm run jargon:live                          # banned words on screen, every page
```

The screenshot is from the demo database at **Thu 21 May 2026** (seed 42).

## Tests
- **168 frontend tests pass** (143 before this phase).
  - `lib/home.test.ts`: the greeting, the summary for 0, 1 and many problems, `joinAnd`, and the all-courses range.
  - `lib/attention.test.ts`: the new order, status keys, sentences, the option count wording, and the empty list.
  - `lib/activity.test.ts`: each action's sentence, sessions grouped per day, relative days, dropping anything older than 7 days, and the 8-item limit.
  - `lib/reasons.test.ts`: `topReason` against the shortfall type.
  - `lib/chart.test.ts`: the Today week.
  - `pages/DashboardPage.test.tsx`: renders with the fake API (no network). It checks the summary, the attention order and buttons, the course cards and reason, this week, the all-clear state, and that dismissing the demo steps is remembered.
- The plain-language and AI usage guards pass. `npm run build` passes, and lint shows the same 14 old warnings and no new ones.
- `npm run jargon:live`: **no banned words on any page.** The first run caught one line on a problem page, an AI-written trade-off saying "Same gain as plan 1". The option card and the confirm dialog showed the AI's headline and trade-off without passing them through `plain()`. They do now, and a `PlanCard` test covers it.

## Known gaps for later phases
- The strategist and explainer prompts still write "plan" (backend, not in scope). `plain()` rewrites it on screen.
- The year chart still uses the indigo lines shared with the course page. They switch to the brand colours when that page is redone.
- The Home page makes about 20 small requests on first load (6 course sparklines, 5 attention lists, 2 option counts, 4 activity calls). That is fine locally. If the hosted backend is slow on a cold start, the sparklines and option counts are the first things to drop.
