# UI-1 report: design system refresh

Goal: a warm, modern look with a clear hierarchy, built as shared parts that the next phases use to redo each page. Frontend only; no API change. Pages themselves are not redone yet.

![UI kit](images/ui_kit.png)

## What changed

**Look (tokens in `frontend/src/index.css`, as CSS variables)**
- Font: Inter (`@fontsource/inter`, weights 400 to 700). Numbers use tabular figures.
- Brand: deep teal (`brand-50` to `brand-900`; primary buttons are `brand-700`).
- Status colours, one meaning each: green on track, amber watch, red behind, blue info, grey done or inactive, teal "your turn".
- Six course accents (`course-1` to `course-6`) for a dot or left border wherever a course appears.
- Page background: very light warm grey (`canvas`). Cards: white, `rounded-xl`, soft shadow (`shadow-card`).
- Type scale: `text-title` 24, `text-section` 18, `text-body` 15, `text-small` 13. Nothing below 12.
- Motion is CSS only: cards fade in, big numbers count up once, rings fill once. All of it is off with "reduce motion".

**Shared parts (`frontend/src/components/ui/`)**, existing exports and props unchanged:
- Restyled: Button (primary, secondary, ghost, danger; sizes sm, md, lg; `icon`; loading spinner), Card and CardHeader (optional icon), Badge, Table (sticky header, row hover, right-aligned numbers, visible row focus), Tabs, form controls, dialogs, toasts, EmptyState (picture or icon), LoadingState (grey skeleton lines instead of a lone spinner), ErrorState.
- New: PageHeader (now in `ui/`, re-exported from `components/PageHeader.tsx`), StatTile, ProgressRing, StatusPill with a fixed status map (`status.ts`), ChanceMeter, StepBar, Callout, HelpTip, Skeleton / SkeletonCard / SkeletonTable / SkeletonChart, DataTable, CourseDot, `useCountUp`.

**Layout**: brand mark, one icon per menu item, teal active item with a left bar, teal count pills, a softer top bar. Menu labels and top-bar wording are unchanged; UI-2 rewrites them.

**`/ui-kit`**: a hidden page (not in the menu) with every part in every state. Screenshot: `npm run screenshots -- --kit` → `docs/images/ui_kit.png`.

## Decisions
- **Shared parts are restyled in place.** The LLM usage page file is unchanged (the guard test passes), but it now shows the new font, colours and cards like every other page.
- **StatusPill is ready but pages still use the older Badge.** Each page switches when it is redone (UI-3 onwards). `statusForRisk()` and `statusForAlert()` map API values to pills.
- **No framer-motion.** CSS animations cover the small motion asked for, with one less dependency.
- **Render tests use `react-dom/server`**, so no jsdom or Testing Library was added.

## Tests
- New `components/ui/designSystem.test.tsx` (22 tests): every status has a label, colour and icon, and labels are unique; ChanceMeter bands (under 50 red, 50 to 80 amber, over 80 green, boundaries included), before and after markers; StepBar done, current and upcoming states.
- All 112 frontend tests pass, including the LLM usage guard. `npm run build` passes. Lint shows warnings only (the same "fast refresh" kind as before).

## Known gaps for later phases
- Pages still hard-code some `indigo` link and accent colours; they go as each page is redone.
- The calendar's own styles were moved to teal, but its event colours still come from `lib/fill.ts`.
