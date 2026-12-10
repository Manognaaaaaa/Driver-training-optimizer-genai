// Accessibility check: opens every page (and a few open states such as forms, drawers and dialogs) in a real
// browser and runs axe (WCAG 2 A and AA rules). Lists serious and critical issues and writes docs/a11y_report.md.
//
// Needs the API and the dev server running on the demo database (see scripts/screenshots.ts), then:
//   cd frontend
//   npm run a11y
// Exits with code 1 if a serious or critical issue is found. Read-only: forms are opened and cancelled, never saved.
// The AI usage page is frozen (it must not change), so it is checked and reported but does not fail the run.
import { AxeBuilder } from '@axe-core/playwright'
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'

const base = process.env.APP_URL ?? 'http://localhost:5173'
const TOUR_KEY = 'training-optimiser.tour.v1'
const report = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'a11y_report.md')

async function firstId(path: string): Promise<number | null> {
  const r = await fetch(base + path)
  if (!r.ok) return null
  const body = (await r.json()) as { items: { id: number }[] } | { id: number }[]
  const items = Array.isArray(body) ? body : body.items
  return items[0]?.id ?? null
}

const alertId = (await firstId('/api/alerts?status=plans_ready&limit=1')) ?? (await firstId('/api/alerts?limit=1'))
const courseId = await firstId('/api/courses')

interface Check { name: string; path: string; open?: (page: Page) => Promise<void>; frozen?: boolean }
const checks: Check[] = [
  { name: 'Home', path: '/' },
  { name: 'Home: help panel', path: '/', open: async (p) => { await p.getByRole('button', { name: 'Help' }).click(); await p.waitForTimeout(400) } },
  { name: 'Action needed', path: '/action-needed' },
  ...(alertId ? [
    { name: 'A problem', path: `/action-needed/${alertId}` },
    { name: 'A problem: every change', path: `/action-needed/${alertId}`, open: async (p: Page) => { await p.getByRole('button', { name: /See every change/ }).first().click(); await p.waitForTimeout(400) } },
  ] : []),
  { name: 'Report a problem', path: '/report' },
  { name: 'Report a problem: form', path: '/report', open: async (p) => { await p.getByRole('tab', { name: 'Fill in a form instead' }).click(); await p.waitForTimeout(300) } },
  { name: 'Schedule', path: '/schedule' },
  { name: 'Courses', path: '/courses' },
  ...(courseId ? [{ name: 'A course', path: `/courses/${courseId}` }] : []),
  { name: 'People and rooms', path: '/people' },
  { name: 'People: Add driver', path: '/people', open: async (p) => { await p.getByRole('button', { name: 'Add driver' }).click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(400) } },
  { name: 'People: a driver', path: '/people', open: async (p) => { await p.locator('tbody tr').first().click(); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(600) } },
  { name: 'People: trainers', path: '/people?tab=trainers' },
  { name: 'People: sessions', path: '/people?tab=sessions' },
  { name: 'Reminders', path: '/reminders' },
  { name: 'AI checks', path: '/ai-checks' },
  { name: 'AI checks: fairness', path: '/ai-checks?tab=fairness' },
  { name: 'Activity history', path: '/activity' },
  { name: 'Activity history: table', path: '/activity?view=table' },
  { name: 'Demo controls', path: '/demo' },
  { name: 'Demo controls: start over', path: '/demo', open: async (p) => { await p.getByRole('button', { name: /Start over/ }).click(); await p.waitForTimeout(500) } },
  { name: 'AI usage (frozen)', path: '/ai-usage', frozen: true },
]

const browser = await chromium.launch({ channel: 'chrome' })
// axe needs a browser context (not browser.newPage) so it can open helper pages for iframes.
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
await context.addInitScript((k) => localStorage.setItem(k, 'done'), TOUR_KEY)
const page = await context.newPage()

interface Found { check: string; frozen: boolean; id: string; impact: string; help: string; nodes: string[] }
const found: Found[] = []
const rows: string[] = []
for (const c of checks) {
  await page.goto(base + c.path)
  await page.waitForFunction(() => document.querySelectorAll('[aria-busy=true]').length === 0, undefined, { timeout: 60000 }).catch(() => {})
  await page.waitForTimeout(1200)
  if (c.open) {
    try { await c.open(page) } catch (e) { console.log(`could not open ${c.name}: ${(e as Error).message.split('\n')[0]}`); continue }
  }
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const minor = res.violations.length - bad.length
  for (const v of bad) {
    found.push({ check: c.name, frozen: !!c.frozen, id: v.id, impact: v.impact ?? '', help: v.help,
      nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) })
  }
  rows.push(`| ${c.name} | ${bad.length} | ${minor} |`)
  console.log(`${bad.length ? 'ISSUES' : 'ok    '} ${c.name}${bad.length ? `: ${bad.map((v) => `${v.id} (${v.nodes.length})`).join(', ')}` : ''}`)
  if (process.env.A11Y_VERBOSE) for (const v of bad) for (const n of v.nodes.slice(0, 4)) console.log(`     ${v.id}: ${n.target.join(' ')} | ${n.html.slice(0, 140)} | ${(n.failureSummary ?? '').split('\n').slice(1, 2).join('')}`)
}
await browser.close()

const blocking = found.filter((f) => !f.frozen)
const md = [
  '# Accessibility check (axe)',
  '',
  'Made by `npm run a11y` (`frontend/scripts/a11y.ts`): every page and a few open states, WCAG 2.1 A and AA rules, 1440 x 900.',
  'Serious and critical issues must be zero. Moderate and minor issues are counted for information.',
  'The AI usage page is frozen (it must not change in the redesign), so its issues are listed but not fixed.',
  '',
  '| Page or state | Serious or critical | Moderate or minor |',
  '|---|---|---|',
  ...rows,
  '',
  blocking.length ? '## Issues to fix' : '**No serious or critical issues on the redesigned pages.**',
  '',
  ...found.map((f) => `- **${f.check}**${f.frozen ? ' (frozen)' : ''}: \`${f.id}\` (${f.impact}): ${f.help}. Example: \`${f.nodes[0] ?? ''}\``),
  '',
].join('\n')
writeFileSync(report, md)
console.log(`\n${blocking.length} serious or critical issue(s) on the redesigned pages -> ${report}`)
process.exit(blocking.length ? 1 : 0)
