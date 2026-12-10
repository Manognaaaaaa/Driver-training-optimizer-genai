# Manager test: script and recording sheet

A short usability test of Training Optimiser with **2 people who are not from computer science**, ideally a training manager or a trainer. Each person does the same 6 everyday tasks while we watch. It takes about 25 minutes per person.

The tasks come from the "Manager tasks" in [ui_audit.md](ui_audit.md). The target for each task is **under 2 minutes** for a first-time user. Results go into the redesign report.

**Roles:** one person runs the test and reads the script (the *host*). A second person, if you have one, times and takes notes (the *note-taker*). With only one of you, keep a phone stopwatch next to the sheet.

---

## 1. Before each tester (setup)

Do this fresh for **each** tester, so Tester B does not see what Tester A changed.

1. **Fresh copy of the demo database.** From the repository root, in PowerShell:

   ```powershell
   cd backend
   $env:DATABASE_URL="sqlite:///./manager_test.db"; python -m scripts.make_demo_db    # seed 42, 20 weeks
   $env:DATABASE_URL="sqlite:///./manager_test.db"; uvicorn app.main:app             # http://localhost:8000
   ```

   ```powershell
   cd frontend
   npm run dev                                                                       # http://localhost:5173
   ```

   Keep `LLM_DEMO_MODE=true` in `backend/.env` so the AI steps replay quickly and give the same answers to both testers. Delete `manager_test.db` after the session.
2. **Demo date:** the app should show **Thu 21 May 2026** on Home. If it does not, rebuild the database; do not move the date with Demo controls.
3. **One problem with options waiting.** Home, under "Needs your attention", should show one course (First Aid) with "3 options ready" and a **Choose an option** button. If it says "Find options" instead, click it once yourself before the tester arrives and wait until the options appear.
4. **Browser at Home.** Open http://localhost:5173 in a full-size browser window, close other tabs, and leave it on Home with the page scrolled to the top. Hide the demo steps banner (the × on it) so it does not guide the tester.
5. **On the table:** this script, two printed recording sheets (section 5), a stopwatch, and a pen.
6. **Screen recording (optional):** only with the tester's spoken OK, and record the screen only, not their face.

---

## 2. Intro to read out

Read this word for word, in a friendly voice.

> "Thanks for helping us. This is an app for a driver training department. It keeps track of the training courses for the year, warns when a course is falling behind, and suggests ways to fix it.
>
> **We're testing the app, not you.** If something is hard to find, that's the app's fault, and it's exactly what we want to learn. There are no wrong answers.
>
> I'll give you 6 small tasks, one at a time. **Please think aloud** as you go: say what you're looking for, what you expect to happen, and anything that confuses you. Even 'I'm not sure what this button does' is really useful.
>
> I'll mostly stay quiet, because we want to see how the app works on its own. If you get stuck, I'll help after a little while. Each task has a time limit, so if I move us on, that's normal.
>
> The dates and people in the app are made up. It thinks today is Thursday 21 May 2026. Nothing you do here affects anything real.
>
> Any questions before we start?"

---

## 3. Rules for the host

- **Read each task exactly as written** in section 4, then start the stopwatch. You may repeat the task wording, but do not rephrase it with words from the screen.
- **Don't help unless they're stuck for 30 seconds.** "Stuck" means no progress: they have stopped, are going in circles, or ask you directly.
- **Then give one hint** (each task has one ready), and mark the task **"with help"**. Only one hint per task.
- **Stop a task after 3 minutes.** Say "Thanks, let's move on to the next one", mark it **"no"**, and before the next task put the app back where the next task starts (each task says where).
- If they ask "Is this right?", answer "What do you think?" or "What would you expect?". Never say "click there".
- Stop the clock when the success check is on screen, or when they say they are done and it is.
- Do not explain the app between tasks. Save all explaining for after the test.

**What to write down**, for each task:
- The **time** in mm:ss, from the end of the task wording to the success check.
- **Success:** yes, with help, or no.
- **Where they went first** (which menu item or button), and any wrong turns.
- **Words they said** when confused or surprised: quote them exactly ("What's an option?").
- **Hesitations**: places they paused for 5 seconds or more, and what was on screen.
- Anything they **misread** or **trusted wrongly** (for example, choosing an option without reading it).

---

## 4. The 6 tasks

For each task: what to say aloud, how to tell it is done, the route we expect through the current app, and the one hint to give if they are stuck.

### Task 1: Which courses are behind, and why?

**Say:** "Looking at this year's training: which courses are falling behind, and why?"

- **Starts from:** Home.
- **Success check:** the tester names **First Aid** (and any other course shown as Behind) and gives the reason shown on its card, for example "not enough seats" or "drivers are missing sessions". Pointing at the card and reading the reason counts.
- **Expected route:** Home → "How each course is doing" cards (the status pill says Behind, the line under it gives the reason). Optional: click the card to open the course and read the reasons. 0 to 1 clicks.
- **Hint if stuck:** "Have a look further down the first page."

### Task 2: Fix the most urgent problem

**Say:** "The app has some suggestions for fixing the most urgent problem. Pick the one you think is best and put it into action."

- **Starts from:** Home (go back to Home if they are elsewhere).
- **Success check:** the green message "what changed" is on screen, with the **See it on the schedule** button, and the problem shows as done.
- **Expected route:** Home → **Choose an option** (on First Aid under "Needs your attention") → read the option cards → **Use this option** on one card → **Use this option** in the "Use this option?" box. 3 clicks. Another route is **Action needed** in the menu → the First Aid card.
- **Note:** also write down which option they chose (the one marked Recommended or another) and why, in their words.
- **Hint if stuck:** "Look at what the first page says needs you."

### Task 3: A trainer is off sick

**Say:** "A trainer called in sick: Ahmed can't come next Tuesday. Tell the app."

- **Starts from:** Home.
- **Success check:** the green "done" message after confirming, saying the change was made, with links to the changed sessions.
- **Expected route:** **Report a problem** in the menu → type the sentence in "What happened?" (or click a matching example) → **Read my message** → check that it found Ahmed and Tue 26 May → **Confirm and apply**. 3 clicks plus typing.
- **Note:** write down whether they typed their own words or used an example, and whether they checked who and when before confirming.
- **Hint if stuck:** "Is there somewhere in the menu to tell the app something has gone wrong?"

### Task 4: Find next week's First Aid sessions

**Say:** "When are the First Aid sessions next week?"

- **Starts from:** Home.
- **Success check:** the schedule shows only First Aid, on the week with its next sessions, and the tester reads out at least one day and time (for example "Tuesday 2 June").
- **Expected route:** **Schedule** in the menu → the **First Aid** chip → if the week is empty, the hint "next session is…" → **Go to that week**. About 3 clicks. Another route: **Courses** → First Aid → "Upcoming sessions".
- **Hint if stuck:** "Where would you look for a calendar?"

### Task 5: A new driver

**Say:** "A new driver, Sara Ali, joined today. Add her."

- **Starts from:** Home.
- **Success check:** after saving, the driver list shows **Sara Ali** with a new employee code (for example D0301), and her profile is open.
- **Expected route:** **People and rooms** in the menu → **Add driver** → type the name, choose any depot, shift and nationality (code and start date are filled in) → **Save**. About 4 clicks plus typing.
- **Note:** if they ask which depot or shift, say "Any one is fine."
- **Hint if stuck:** "Drivers are people. Is there a place in the menu for people?"

### Task 6: Is the AI fair?

**Say:** "In one sentence, are the AI's suggestions fair?"

- **Starts from:** Home.
- **Success check:** the tester is on **AI checks → Fairness** and says one sentence in their own words that matches the summary on screen (for example, which group carries more changes than its share, or that it looks fair). Bonus: they notice that nationality is never given to the AI.
- **Expected route:** **AI checks** in the menu → the **Fairness** tab → read the one-sentence summary. 2 clicks.
- **Note:** write their sentence down word for word.
- **Hint if stuck:** "Look in the menu for something about checking the AI."

---

## 5. Recording sheets

Time is mm:ss. Success is **yes**, **with help** or **no**. Leave a cell empty for anything not seen.

### Tester A

Role (manager / trainer / other): ______  Date: ______  Host: ______  Note-taker: ______

| # | Task | Time (mm:ss) | Success (yes / with help / no) | Comments (first click, wrong turns, quotes) |
|---|---|---|---|---|
| 1 | Which courses are behind, and why? | | | |
| 2 | Fix the most urgent problem | | | |
| 3 | A trainer is off sick | | | |
| 4 | Find next week's First Aid sessions | | | |
| 5 | A new driver | | | |
| 6 | Is the AI fair? | | | |

### Tester B

Role (manager / trainer / other): ______  Date: ______  Host: ______  Note-taker: ______

| # | Task | Time (mm:ss) | Success (yes / with help / no) | Comments (first click, wrong turns, quotes) |
|---|---|---|---|---|
| 1 | Which courses are behind, and why? | | | |
| 2 | Fix the most urgent problem | | | |
| 3 | A trainer is off sick | | | |
| 4 | Find next week's First Aid sessions | | | |
| 5 | A new driver | | | |
| 6 | Is the AI fair? | | | |

---

## 6. After the test: 5 questions

Ask these right after task 6, before explaining anything. Write the answers down in their words.

1. "What was the hardest part, and why?"
2. "Was there a word or button you didn't understand?"
3. "Would you trust the AI's suggestion enough to use it? Why, or why not?"
4. "If you used this every week, what one thing would you change?"
5. "On a scale of 1 to 5, how easy was the app to use? 1 is very hard, 5 is very easy."

| Question | Tester A | Tester B |
|---|---|---|
| 1. Hardest part | | |
| 2. Words or buttons not understood | | |
| 3. Would you trust the AI's suggestion? Why? | | |
| 4. One thing to change | | |
| 5. Ease (1 to 5) | | |

Then thank them, and now answer any questions they have about the app.

---

## 7. Summary to fill in

Average time = (Tester A time + Tester B time) ÷ 2. For a task stopped at 3 minutes, count 3:00. Target: under 2:00 per task.

| # | Task | Tester A | Tester B | Average time | Under 2:00? | Successes without help (of 2) |
|---|---|---|---|---|---|---|
| 1 | Which courses are behind, and why? | | | | | |
| 2 | Fix the most urgent problem | | | | | |
| 3 | A trainer is off sick | | | | | |
| 4 | Find next week's First Aid sessions | | | | | |
| 5 | A new driver | | | | | |
| 6 | Is the AI fair? | | | | | |

| Overall | Result |
|---|---|
| Tasks under 2:00 on average (of 6) | |
| Tasks done without help by both testers (of 6) | |
| Average ease rating (1 to 5) | |
| Biggest problem seen | |
| Fix to make first | |
