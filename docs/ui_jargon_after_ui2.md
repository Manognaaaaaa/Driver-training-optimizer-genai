# UI jargon scan (ui_jargon_after_ui2)

Every user-visible string in `frontend/src/` (JSX text, labels, titles, placeholders, toasts and text built in `lib/`) that contains a technical word.
Made by `npm run jargon` (`frontend/scripts/jargon_scan.ts`). Tests and the LLM usage page are not scanned.
A few rows may be code strings (log keys, CSS) that the scanner could not tell from text; they are kept rather than risk missing real text.

**12 strings** in **3 files** across 113 scanned files.

## By word

| Word | Strings |
|---|---:|
| strategy | 4 |
| token | 4 |
| round 2 | 3 |
| solver | 2 |
| round 1 | 1 |

Not found: shortfall, p_hit, spec, lever, pareto, burden, disparity, enrollment, treatment, control, grounding, nonce, EWMA, lead time, entity, payload, schema, API, sim, CP-SAT, LLM.

## By file

| File | Strings |
|---|---:|
| components/howAiMade/HowAiMadeThese.tsx | 7 |
| components/howAiMade/StrategyCard.tsx | 3 |
| components/howAiMade/RunTimeline.tsx | 2 |

## Every string

| File | Line | Words | String |
|---|---:|---|---|
| components/howAiMade/HowAiMadeThese.tsx | 27 | strategy, solver | The AI suggests five strategies, a solver turns each into exact bookings, and the rule check tests every one. |
| components/howAiMade/HowAiMadeThese.tsx | 32 | token | tokens |
| components/howAiMade/HowAiMadeThese.tsx | 35 | strategy | AI unavailable: built-in strategies used |
| components/howAiMade/HowAiMadeThese.tsx | 39 | token | AI, … tokens |
| components/howAiMade/HowAiMadeThese.tsx | 52 | strategy | The AI could not improve the strategies this time, so the first round stands. |
| components/howAiMade/HowAiMadeThese.tsx | 57 | strategy, round 1 | Round 1: first strategies |
| components/howAiMade/HowAiMadeThese.tsx | 57 | round 2 | Round 2: replacements after seeing the results |
| components/howAiMade/RunTimeline.tsx | 18 | token | Every step the app and the AI took, in order. The scheduler turns each AI idea into exact bookings and the rule check tests every one. Tokens are the pieces of … |
| components/howAiMade/RunTimeline.tsx | 28 | token | tokens |
| components/howAiMade/StrategyCard.tsx | 27 | solver | the solver found nothing to change. |
| components/howAiMade/StrategyCard.tsx | 37 | round 2 | Not offered after round 2 |
| components/howAiMade/StrategyCard.tsx | 80 | round 2 | New in round 2 |
