# UI-6 report: People and rooms, Reminders, AI checks, Activity history, Demo controls

Goal: manager task 5 ("add a new driver") takes under 2 minutes for a first-time user, and the trust and demo pages read in plain English. Frontend only, existing endpoints only. The AI usage page is unchanged (its guard test passes).

| Task | Before (audit) | Now |
|---|---|---|
| 5. Add a new driver | "Master data", "New driver", about 9 clicks plus typing; the employee code had to be invented; the new driver was lost in a 300-row table | **People and rooms**, **Add driver**, type the name and nationality, **Save**: 4 clicks, 29 seconds from Home in the live check. The code (D0301) and hire date (the demo date) are filled in; after saving, the table shows only the new driver and their profile opens |

## What changed
1. **People and rooms** ([list](images/ui_after/people.png), [Add driver](images/ui_after/people_add.png))
   - Tabs with icons (Drivers, Trainers, Rooms, Courses, Sessions). The tab is kept in the link (`?tab=trainers`).
   - Filter chips replace the dropdowns: depot, shift and status for drivers; "Can teach" for trainers; depot for rooms; course and status for sessions. "New X" is now **Add X**.
   - Drivers and trainers show round initials, the name with the employee code under it, and a coloured shift pill. Trainers show the courses they teach as course-colour dots.
   - The driver profile has icon rows (depot, shift, hire date, **N courses done this year**, nationality marked "HR record only, never sent to the AI").
   - Add driver is one column with labels above and helper text under each field (for example "Night shift drivers can't attend morning sessions."). It checks before sending: "Please enter a first and last name."
   - Refused changes are plain sentences (`lib/plainErrors.ts`): "This trainer is already teaching at that time.", "Another driver already has this employee code. Use the suggested one, or pick a different code."
   - A delete refused because of history becomes a gentle note with a **Deactivate** button.
2. **Reminders** ([shot](images/ui_after/reminders.png))
   - Leads with the result: "Drivers who got a reminder turned up 69% of the time, against 67% without. The gap is too small to say yet whether reminders help." (It also covers no data, too few finished, and a clear gap: "about 5 points more".)
   - A two-bar chart with a help tip for the uncertainty range.
   - Recent reminders as message bubbles: the first name, the course and time, the message (or "No reminder: comparison group") and an outcome pill (came, missed, upcoming, cancelled).
   - The weekly batches and token numbers are folded away under "How the reminders were sent".
3. **AI checks** ([scorecard](images/ui_after/ai_checks.png), [fairness](images/ui_after/fairness.png))
   - **Scorecard:** 7 tiles with a traffic light, a plain title ("The AI never books someone who breaks a rule", "Personal details never reach the AI", ...), the number, the target, one sentence of meaning and, when not on target, what to do. A summary line: "3 of 7 checks on target." Technical names are only inside each tile's folded Details and the folded "All checks" list.
   - **Fairness:** "Is the extra load shared fairly?", a one-sentence summary ("Rotating-shift drivers ... carry more changes than their share."), and a bar per group by shift, depot and nationality against a "fair" line at 1.0 and a "too high" line at 1.25. A note says nationality is never sent to the AI.
4. **Activity history** ([shot](images/ui_after/activity.png))
   - A timeline by default: one sentence per event with an icon and who did it (**You**, **The AI**, **The app**, **Demo clock**), grouped by demo day (Today, Yesterday, "Mon 18 May"). Repeated rows collapse ("48 drivers booked").
   - Who and What filter chips. **Table view** (`?view=table`) keeps the old table and the CSV export; its "Sim time" header is now "Demo date".
   - The "How the AI made these" drawer has step icons and plain stage names.
5. **Demo controls** ([shot](images/ui_after/demo.png))
   - "This app runs on a demo year. Move the date forward to see training happen, problems appear and the AI respond."
   - A big Play / Pause, speed chips (Slow 5 s, Normal 3 s, Fast 1 s), **Next day**, **Next week**, **Jump 4 weeks** and **Start over** (red, with a confirm).
   - A Jan to Dec strip with today's marker and "Day 151 of 365"; phones show J F M ... so the labels don't overlap.
   - The Google Calendar card says "Connected", "Practice mode, nothing is sent" or "Not working", with the reason.

## Decisions
- People and rooms (task 5) was built in this session. AI checks + Reminders and Activity history + Demo controls were built at the same time in two sessions, then merged into `ui-6-data-trust-demo`.
- **"Courses done" is in the profile, not the table.** The driver list does not return it, and asking for it per row would be 20 extra requests a page.
- **"The AI answers when asked"** shows the answer rate (target at least 95%), the opposite of the server's failure rate, so the number matches the title. The traffic light is still the server's.

## Fixed during the live check
- The AI answers tile showed "99%, target at most 5%" (the failure rate) under a positive title. Now inverted as above.
- Activity history: rows come newest-first by real time, not demo date, so a demo day could appear twice (and React warned about duplicate keys). Days are now merged and sorted.
- The year strip's month names overlapped on phones.

## Known gaps
- New drivers get a sample supervisor note from the backend, written as if they had a work history. That is backend data (out of scope).
- The chosen speed on Demo controls is not remembered after leaving the page; it goes back to Normal.

## Tests
- **310 frontend tests pass** (244 after the People and rooms commits, 234 before this phase). New tests cover:
  - the plain 409 messages and the deactivate-instead check
  - the next employee code and the driver form messages
  - Add driver: the suggested code, today's hire date, the new driver shown and opened after saving, nothing sent while fields are wrong, and a refused save in plain words
  - the reminder result sentence (normal, no data, too few, no clear gap)
  - the scorecard tiles (traffic light, title, value, target) and the inverted AI answers tile
  - the fairness summary
  - the timeline: who labels, sentences, collapsed repeats, grouping by day, one group per day
  - the demo year strip
- The build passes. Lint shows the same 14 old warnings and no new ones. `npm run jargon:live` finds no banned words on any page.
- Live check on a copy of the database (deleted afterwards): task 5 as above; Next day; Play then Pause (the date stops); every page at phone width; the console.

## How to run (PowerShell)
```powershell
npm test
npm run build
npm run screenshots -- --ui6      # -> docs/images/ui_after/ (reads only; the Add driver form is cancelled)
npm run jargon:live
```
