# UI-5 report: Report a problem, Schedule, Courses

Goal: the audit's manager tasks 3 and 4 each take under 2 minutes for a first-time user. Frontend only, existing endpoints only. The AI usage page is unchanged (its guard test passes).

| Task | Before (audit) | Now |
|---|---|---|
| 3. Report "Trainer Ahmed is sick next Tuesday" and confirm it | Found under "Disruptions"; 4 clicks plus typing; the card led with "Read by groq, 1887 tokens" | **Report a problem**, then click the example chip, **Read my message** and **Confirm and apply**: 3 clicks, about 10 seconds in the live check |
| 4. Find next week's First Aid sessions | 4 to 5 clicks; an empty week gave no hint | **Schedule**, then the **First Aid** chip; the empty-week hint, then **Go to that week**, then the session: 3 clicks |

## What changed
1. **Report a problem** ([before reading](images/ui_after/report_problem.png), [done](images/ui_after/report_problem_done.png))
   - A large "What happened?" box with 4 example chips. While it reads, it shows "Reading your message...".
   - Each item becomes a card with an icon and labelled facts (who, when, sessions and bookings affected).
   - A clear match (score 90 or more and at least 10 ahead of the next) shows a green "found" with no picker. Choices show as radio cards with the room, trainer and bookings.
   - **Confirm and apply** stays off until every item is settled, with the reason beside it ("Pick a session for item 2 first.").
   - "No session found" is a friendly note with **See that day on the schedule**.
   - After applying, a green message links to the changed sessions and to any problem it opened.
   - The provider and token count are gone from this screen (they are on AI usage). The history is a timeline, and the manual form is "Fill in a form instead".
2. **Schedule** ([shot](images/ui_after/schedule.png))
   - Sessions are coloured by course, with "14/16" and a thin fill bar inside each one; cancelled sessions are striped.
   - Course and depot chips replace the dropdowns, with a colour legend.
   - Filters live in the link: `?course=`, `?depot=`, `?from=` and `?sessions=`.
   - An empty week with a course chosen says when the next session is, with a button to jump there.
   - The session drawer shows the course colour, icon rows, "14 of 16 booked" and a shift chip for each driver.
3. **Courses** ([list](images/ui_after/courses.png), [course](images/ui_after/course.png))
   - The list shows the Home health cards, most urgent first, with a Cards / Table toggle (`?view=table`).
   - The course page shows: a colour edge and status; a progress ring, the expected range and the chance; the year chart with Today; the reasons with icons; the upcoming sessions with fill bars and **See all on the schedule**; the current problem card (now linking to `/action-needed/<id>`); and the options used for this course.

## Decisions
- The two pieces that touch separate files were built at the same time in two sessions (Schedule and session drawer; Courses list and Course page), then merged into `ui-5-report-schedule`. Report a problem was built in this session.
- "The forecast has been updated" from the prompt is written as "The expected totals have been updated", because the plain-language guard bans "forecast".
- An item that matched a name but has nothing scheduled (for example, the course matched but there is no session that day) is never shown as "found" or counted as settled. The live check caught this.

## Known gaps
- **Backend parser:** "Cancel the First Aid session on Monday at 9", typed on Thu 21 May, was read as Fri 22 May instead of Mon 25 May. That is in the parser prompt or date handling (backend, out of scope for this phase). The page now shows the result honestly as "No scheduled First Aid session found Fri 22 May (morning)", with a link to that day.
- **Week-view legend:** it repeats the chip colours. It could be dropped if the chips are enough.

## Tests
- **234 frontend tests pass** (196 before this phase). New tests cover:
  - the disruption logic: clear matches, the blocker wording, facts, nothing-found, affected sessions
  - `DisruptionCard`: no picker for a 100% match, radio cards and the blocked confirm, the nothing-found note, the success links
  - the example chips
  - the schedule link filters and the next-session hint
  - the Courses toggle, `usedOptions`, and the Course page problem link and options list
- The build passes. Lint shows the same 14 old warnings and no new ones. `npm run jargon:live` finds no banned words on any page.
- Live check on a copy of the database (deleted afterwards): tasks 3 and 4 as above, at phone width too.

## How to run (PowerShell)
```powershell
npm test
npm run build
npm run screenshots -- --ui5      # -> docs/images/ui_after/ (reads only)
npm run jargon:live
```
