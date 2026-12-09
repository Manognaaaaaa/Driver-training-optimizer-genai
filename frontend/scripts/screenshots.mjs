// Full-page screenshots of every page, for the UI audit (docs/ui_audit.md) and the README.
//
//   npm run screenshots -- before                 # -> docs/images/before/
//   npm run screenshots -- after
//   $env:APP_URL="http://localhost:5180"; npm run screenshots -- before
//
// Needs the API and the Vite dev server running on a demo database (python -m scripts.make_demo_db).
// Uses the installed Google Chrome (channel "chrome"), so no browser download is needed.
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const label = process.argv[2] ?? 'before'
const base = process.env.APP_URL ?? 'http://localhost:5173'
const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'images', label)
mkdirSync(out, { recursive: true })

async function api(path) {
  const r = await fetch(base + path)
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  return r.json()
}

const ready = (await api('/api/alerts?status=plans_ready&limit=1')).items[0]
  ?? (await api('/api/alerts?limit=1')).items[0]
const course = ready?.course_id ?? (await api('/api/courses?limit=1')).items[0].id
// An approved alert shows the result banner; its calendar link shows only the sessions the plan changed.
const approved = (await api('/api/alerts?status=approved&limit=1')).items[0]
const result = approved ? (await api(`/api/alerts/${approved.id}/plans`)).approved : null
const changed = result ? [...new Set([...(result.new_session_ids ?? []), ...(result.changed_session_ids ?? [])])] : []

const pages = [
  ['dashboard', '/'],
  ['course_detail', `/courses/${course}`],
  ['alerts', '/alerts'],
  ['alert_detail', ready ? `/alerts/${ready.id}` : '/alerts'],
  ...(approved ? [['alert_approved', `/alerts/${approved.id}`]] : []),
  ...(changed.length ? [['calendar_plan', `/calendar?sessions=${changed.join(',')}`]] : []),
  ['disruptions', '/disruptions'],
  ['calendar', '/calendar'],
  ['master_data', '/master-data', ['Drivers', 'Trainers', 'Rooms', 'Courses', 'Sessions']],
  ['simulation', '/simulation'],
  ['fairness', '/fairness'],
  ['responsible_ai', '/responsible-ai'],
  ['audit_log', '/audit-log'],
  ['llm_usage', '/llm-usage'],
  ['reminders', '/reminders'],
]
const narrow = new Set(['dashboard', 'alert_detail'])     // also shot at 1280 wide

const browser = await chromium.launch({ channel: 'chrome' })

// The app scrolls inside <main>, not the window, so a full-page shot would stop at the viewport.
// This lets the document grow to its full height for the shot.
const FULL_HEIGHT = 'html, body, #root, #root > div { height: auto !important; overflow: visible !important; } ' +
  'main { overflow: visible !important; } #root > div { min-height: 100vh; }'

async function settle(page) {
  // No "networkidle": the live-updates stream (SSE) keeps a request open forever.
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => document.querySelector('main')?.innerText.trim().length > 0, null, { timeout: 15000 }).catch(() => {})
  // wait until no "Loading..." text is left (max 15 s)
  await page.waitForFunction(() => !/Loading/.test(document.querySelector('main')?.innerText ?? ''), null, { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(800)      // charts animate in
}

async function snap(page, path) {
  const style = await page.addStyleTag({ content: FULL_HEIGHT })
  await page.screenshot({ path, fullPage: true })
  await style.evaluate((el) => el.remove())
}

async function shoot(name, path, width, tabs) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  const started = Date.now()
  await page.goto(base + path)
  await settle(page)
  const ms = Date.now() - started
  const suffix = width === 1440 ? '' : `_${width}`
  if (tabs) {
    for (const t of tabs) {
      const tab = page.getByRole('tab', { name: t }).or(page.getByRole('button', { name: t, exact: true })).first()
      await tab.click()
      await settle(page)
      await snap(page, join(out, `${name}_${t.toLowerCase()}${suffix}.png`))
    }
  } else {
    await snap(page, join(out, `${name}${suffix}.png`))
  }
  const errors = await page.evaluate(() => document.body.innerText.match(/Could not [^\n]*/g) ?? [])
  console.log(`${name}${suffix}: ${ms} ms${errors.length ? `  ERRORS: ${errors.join(' | ')}` : ''}`)
  await page.close()
}

for (const [name, path, tabs] of pages) {
  await shoot(name, path, 1440, tabs)
  if (narrow.has(name)) await shoot(name, path, 1280, tabs)
}
await browser.close()
console.log(`Saved to ${out}`)
