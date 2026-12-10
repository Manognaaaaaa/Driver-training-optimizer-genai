# UI-4 report: Problem and decision flow

Goal: a first-time user can get from Home to a chosen option without help. Frontend only, existing endpoints only. The AI usage page is unchanged (its guard test passes).

![Problem page](images/ui_after/problem.png)

## What changed
1. **Action needed** shows cards instead of a table, with filter chips (Waiting for you, In progress, Done, All). The chip is kept in the link (`?show=`) and each chip shows a count. Each card has the course colour, a status pill, the problem type, the expected total, how long it has been open, today's chance and one button ([action_needed.png](images/ui_after/action_needed.png)).
2. **Problem page**, top to bottom:
   - Step bar (Spotted, Options ready, You choose, Schedule updated) with a hint. On a phone it reads "Step N of 4".
   - Summary card: one sentence, a progress ring, the expected range, today's chance, and the reasons with icons.
   - A warning when the chance has moved since the options were made, with **Make new options**.
   - The AI message, labelled as checked against the data, with a help tip.
   - **Choose one option** with a verdict callout.
3. **Option cards** sit side by side and line up row by row. Each has:
   - a plain title and a Recommended ribbon (highest chance without a fairness warning)
   - the chance before and after
   - three lines on what it does
   - a fairness sentence
   - **See every change** (a drawer grouped by day)
   - **Use this option** / **Not this one**
4. **Confirm dialog** shows a Now/After table and "This updates the schedule and the Google Calendar."
5. **After the choice** a green callout lists what changed and has **See it on the schedule** ([problem_approved.png](images/ui_after/problem_approved.png)).
6. **Make new options** asks before it runs ("This replaces the options above."). While it runs, a 5-stage progress list shows ([making_options.png](images/ui_after/making_options.png)). "How the AI made these options" stays folded at the bottom.

## Decisions
- The API filters problems by only one status at a time, so the list loads up to 100 problems and the chips filter them in the browser.
- The fairness sentence is a simple frontend rule: one shift or depot taking 60% or more of at least 6 changes counts as uneven. The real check stays on the AI checks page, and the card links to it.
- When the server refuses an option that no longer fits, the page shows its own plain sentence and lists the clashes. The server's wording is not shown.
- The `making_options.png` screenshot is staged: the screenshot script answers the two progress requests in the browser, so no AI run is needed.

## Tests
- **196 frontend tests pass** (168 before this phase). They cover:
  - `lib/options`, `lib/problems`, the steps and the progress stages
  - `PlanCard` and the changes drawer
  - `AlertDetailPage`: the verdict, the recommended option, the confirm dialog, the out-of-date warning and the state after a choice
  - `AlertsPage`: the chips and counts
- The guards pass, the build passes, there are no new lint warnings, and `npm run jargon:live` is clean on all 13 pages.
- Live check on a copy of the database: the first two options were refused (they clashed with First Aid's bookings) and the page handled it correctly; the third was used successfully. The phone layout was also checked.

## How to run (PowerShell)
```powershell
npm test
npm run build
npm run screenshots -- --ui4      # -> docs/images/ui_after/ (reads only)
```
