# UI jargon scan (ui_jargon_before)

Every user-visible string in `frontend/src/` (JSX text, labels, titles, placeholders, toasts and text built in `lib/`) that contains a technical word.
Made by `npm run jargon` (`frontend/scripts/jargon_scan.ts`). Tests and the LLM usage page are not scanned.
A few rows may be code strings (log keys, CSS) that the scanner could not tell from text; they are kept rather than risk missing real text.

**40 strings** in **16 files** across 90 scanned files.

## By word

| Word | Strings |
|---|---:|
| strategy | 10 |
| burden | 9 |
| solver | 6 |
| token | 6 |
| control | 4 |
| API | 4 |
| round 2 | 3 |
| round 1 | 1 |
| sim | 1 |
| LLM | 1 |

Not found: shortfall, p_hit, spec, lever, pareto, disparity, enrollment, treatment, grounding, nonce, EWMA, lead time, entity, payload, schema, CP-SAT.

## By file

| File | Strings |
|---|---:|
| pages/FairnessPage.tsx | 9 |
| components/planner/PlannerPanel.tsx | 7 |
| pages/RemindersPage.tsx | 5 |
| components/planner/StrategyCard.tsx | 4 |
| components/Layout.tsx | 3 |
| lib/planner.ts | 2 |
| components/audit/RunTimeline.tsx | 1 |
| components/dashboard/NeedsAttention.tsx | 1 |
| components/disruptions/DisruptionCard.tsx | 1 |
| components/inbox/PlanCard.tsx | 1 |
| lib/alertSteps.ts | 1 |
| lib/demo.ts | 1 |
| lib/reminders.ts | 1 |
| pages/AuditLogPage.tsx | 1 |
| pages/ResponsibleAiPage.tsx | 1 |
| routes.tsx | 1 |

## Every string

| File | Line | Words | String |
|---|---:|---|---|
| components/Layout.tsx | 95 | API | Checking API |
| components/Layout.tsx | 95 | API | API connected |
| components/Layout.tsx | 95 | API | API offline |
| components/audit/RunTimeline.tsx | 28 | token | tokens |
| components/dashboard/NeedsAttention.tsx | 11 | API | Check that the API is running. |
| components/disruptions/DisruptionCard.tsx | 47 | token | tokens |
| components/inbox/PlanCard.tsx | 56 | solver | Made by the simple fill-the-seats method, not the solver. |
| components/planner/PlannerPanel.tsx | 27 | strategy, solver | The AI suggests five strategies, a solver turns each into exact bookings, and every booking is checked against the rules. The best 3 plans are shown for you to … |
| components/planner/PlannerPanel.tsx | 85 | token | tokens |
| components/planner/PlannerPanel.tsx | 88 | strategy | AI unavailable: built-in strategies used |
| components/planner/PlannerPanel.tsx | 92 | token | AI, … tokens |
| components/planner/PlannerPanel.tsx | 105 | strategy | The AI could not improve the strategies this time, so the first round stands. |
| components/planner/PlannerPanel.tsx | 110 | strategy, round 1 | Round 1: first strategies |
| components/planner/PlannerPanel.tsx | 110 | round 2 | Round 2: replacements after seeing the results |
| components/planner/StrategyCard.tsx | 27 | solver | the solver found nothing to change. |
| components/planner/StrategyCard.tsx | 37 | round 2 | Not offered after round 2 |
| components/planner/StrategyCard.tsx | 78 | strategy | Unnamed strategy |
| components/planner/StrategyCard.tsx | 79 | round 2 | New in round 2 |
| lib/alertSteps.ts | 15 | solver | The AI and the solver are working. This takes about half a minute. |
| lib/demo.ts | 34 | strategy, solver | On the alert, the AI proposes strategies, the solver builds plans and the best 3 are shown. |
| lib/planner.ts | 157 | strategy | Asking the AI for strategies |
| lib/planner.ts | 160 | strategy | Asking the AI to improve the strategies |
| lib/reminders.ts | 85 | control | No reminder (control) |
| pages/AuditLogPage.tsx | 68 | sim | Sim time |
| pages/FairnessPage.tsx | 24 | burden | Who carries the extra load of plan changes. A group's share of the burden is compared with its share of the drivers who still need the course. A ratio above 1.2… |
| pages/FairnessPage.tsx | 37 | burden | Working out the burden... |
| pages/FairnessPage.tsx | 56 | burden | burden points in total |
| pages/FairnessPage.tsx | 68 | burden | No burden yet |
| pages/FairnessPage.tsx | 78 | burden | No burden in these plans yet. Burden comes from moves and from bookings outside a driver's preferred slot or on a rest day. |
| pages/FairnessPage.tsx | 86 | burden | Burden share / pool share |
| pages/FairnessPage.tsx | 98 | burden | Share of the burden |
| pages/FairnessPage.tsx | 116 | burden | Burden per plan. Moves count 1; a booking outside the driver's preferred slot counts 1; a booking on a rest day counts 1. |
| pages/FairnessPage.tsx | 142 | strategy, solver | The solver caps how much of a plan's changes any one shift or depot may take, as part of every strategy. |
| pages/RemindersPage.tsx | 82 | control | Control |
| pages/RemindersPage.tsx | 90 | control | No message (control) |
| pages/RemindersPage.tsx | 155 | token | Bookings with an expected show-up below … are picked. … messages written by AI, … from the standard template. … AI tokens in … calls.${failed ? |
| pages/RemindersPage.tsx | 160 | control | Control |
| pages/RemindersPage.tsx | 160 | token | Tokens per call |
| pages/ResponsibleAiPage.tsx | 18 | strategy, burden | How well the AI parts of the planner behave: are the strategies valid, are the messages grounded in facts, does any personal data reach a prompt, who carries th… |
| routes.tsx | 43 | LLM | LLM usage |
