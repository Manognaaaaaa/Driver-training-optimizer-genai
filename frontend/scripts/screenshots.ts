// Full-page screenshots of every page at 1440 x 900, for the UI audit (docs/ui_audit.md).
//
// Before running (PowerShell), the API and the Vite dev server must be up on a demo database:
//   cd backend
//   $env:DATABASE_URL="sqlite:///./ui_demo.db"; python -m scripts.make_demo_db   # seed 42, 20 weeks
//   $env:DATABASE_URL="sqlite:///./ui_demo.db"; uvicorn app.main:app            # http://localhost:8000
//   cd ..\frontend; npm run dev                                                  # http://localhost:5173
//
// Then, in another window:
//   cd frontend
//   npm run screenshots                       # -> docs/images/ui_before/
//   npm run screenshots -- ui_after           # -> docs/images/ui_after/
//   npm run screenshots -- --kit              # -> docs/images/ui_kit.png (the /ui-kit page only)
//   $env:APP_URL="http://localhost:5180"; npm run screenshots
//
// Node 24 runs this .ts file directly (type stripping), so there is no build step.
// Uses the installed Google Chrome (channel "chrome"), so no browser download is needed.
//
// Disruptions: if no typed message is waiting for a check, the script types one and clicks "Read message".
// That runs the message parser and stores one parsed (not applied) disruption in the demo database.
// It never clicks Confirm, so the schedule does not change.
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'

const base = process.env.APP_URL ?? 'http://localhost:5173'
const images = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'images')

// npm run screenshots -- --kit: only the design-system page /ui-kit, to docs/images/ui_kit.png.
// Shot with reduced motion, so numbers and rings show their final values.
if (process.argv[2] === '--kit') {
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await page.goto(base + '/ui-kit')
  await page.getByRole('heading', { name: 'UI kit' }).waitFor()
  await page.waitForTimeout(800)
  await page.addStyleTag({ content: 'html, body, #root, #root > div { height: auto !important; overflow: visible !important; } main { overflow: visible !important; }' })
  await page.screenshot({ path: join(images, 'ui_kit.png'), fullPage: true })
  await browser.close()
  console.log(`Saved ${join(images, 'ui_kit.png')}`)
  process.exit(0)
}

const label = process.argv[2] ?? 'ui_before'
const out = join(images, label)
mkdirSync(out, { recursive: true })

const WIDTH = 1440
const SAMPLE_MESSAGE = 'Trainer Ahmed is sick next Tuesday'

interface ListResponse<T> { items: T[] }
interface AlertRow { id: number; course_id: number }
interface IdRow { id: number }

async function api<T>(path: string): Promise<T> {
  const r = await fetch(base + path)
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  return r.json() as Promise<T>
}

const ready = (await api<ListResponse<AlertRow>>('/api/alerts?status=plans_ready&limit=1')).items[0]
  ?? (await api<ListResponse<AlertRow>>('/api/alerts?limit=1')).items[0]
const course = ready?.course_id ?? (await api<ListResponse<IdRow>>('/api/courses?limit=1')).items[0].id
const approved = (await api<ListResponse<AlertRow>>('/api/alerts?status=approved&limit=1')).items[0]
// A typed message that was read but not yet confirmed: the Disruptions page opens it with ?open=<id>.
const waiting = (await api<ListResponse<IdRow>>('/api/disruptions?status=parsed&source=typed&limit=1')).items[0]
  ?? (await api<ListResponse<IdRow>>('/api/disruptions?status=needs_confirmation&source=typed&limit=1')).items[0]

type Action = (page: Page) => Promise<void>
type Shot = { name: string; path: string; tabs?: string[]; action?: Action }

const readMessage: Action = async (page) => {
  await page.getByPlaceholder(/For example/).fill(SAMPLE_MESSAGE)
  await page.getByRole('button', { name: 'Read message' }).click()
  // the check card appears once the parser answers (can take a few seconds with a real model)
  await page.getByRole('button', { name: /Confirm/ }).first().waitFor({ timeout: 60000 }).catch(() => {})
}

const pages: Shot[] = [
  { name: 'dashboard', path: '/' },
  { name: 'courses', path: '/courses' },
  { name: 'course_detail', path: `/courses/${course}` },
  { name: 'master_data', path: '/master-data', tabs: ['Drivers', 'Trainers', 'Rooms', 'Courses', 'Sessions'] },
  { name: 'calendar', path: '/calendar' },
  { name: 'alerts', path: '/alerts' },
  { name: 'alert_detail', path: ready ? `/alerts/${ready.id}` : '/alerts' },
  ...(approved ? [{ name: 'alert_approved', path: `/alerts/${approved.id}` }] : []),
  waiting
    ? { name: 'disruptions', path: `/disruptions?open=${waiting.id}` }
    : { name: 'disruptions', path: '/disruptions', action: readMessage },
  { name: 'reminders', path: '/reminders' },
  { name: 'responsible_ai', path: '/responsible-ai' },
  { name: 'fairness', path: '/fairness' },
  { name: 'audit_log', path: '/audit-log' },
  { name: 'llm_usage', path: '/llm-usage' },
  { name: 'simulation', path: '/simulation' },
]

const browser = await chromium.launch({ channel: 'chrome' })

// The app scrolls inside <main>, not the window, so a full-page shot would stop at the viewport.
// This lets the document grow to its full height for the shot.
const FULL_HEIGHT = 'html, body, #root, #root > div { height: auto !important; overflow: visible !important; } ' +
  'main { overflow: visible !important; } #root > div { min-height: 100vh; }'

async function settle(page: Page) {
  // No "networkidle": the live-updates stream (SSE) keeps a request open forever.
  await page.waitForLoadState('domcontentloaded')
  await page.waitForFunction(() => (document.querySelector('main')?.textContent ?? '').trim().length > 0, null, { timeout: 15000 }).catch(() => {})
  // wait until no "Loading..." or "Checking" text is left (max 15 s)
  await page.waitForFunction(() => !/Loading|Checking/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(800)      // charts animate in
}

async function snap(page: Page, path: string) {
  const style = await page.addStyleTag({ content: FULL_HEIGHT })
  await page.screenshot({ path, fullPage: true })
  await style.evaluate((el) => (el as Element).remove())
}

async function shoot({ name, path, tabs, action }: Shot) {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: 900 } })
  const started = Date.now()
  await page.goto(base + path)
  await settle(page)
  if (action) {
    await action(page)
    await settle(page)
  }
  const ms = Date.now() - started
  if (tabs) {
    for (const t of tabs) {
      const tab = page.getByRole('tab', { name: t }).or(page.getByRole('button', { name: t, exact: true })).first()
      await tab.click()
      await settle(page)
      await snap(page, join(out, `${name}_${t.toLowerCase()}.png`))
    }
  } else {
    await snap(page, join(out, `${name}.png`))
  }
  const errors = await page.evaluate(() => document.body.innerText.match(/Could not [^\n]*/g) ?? [])
  console.log(`${name}: ${ms} ms${errors.length ? `  ERRORS: ${errors.join(' | ')}` : ''}`)
  await page.close()
}

for (const shot of pages) await shoot(shot)
await browser.close()
console.log(`Saved to ${out}`)
