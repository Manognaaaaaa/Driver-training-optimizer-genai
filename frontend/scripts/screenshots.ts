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
//   npm run screenshots -- --ui2              # -> docs/images/ui_2/ (navigation, help panel, tour)
//   npm run screenshots -- --home             # -> docs/images/ui_after/home.png (Home only; reads, changes nothing)
//   npm run screenshots -- --ui5              # -> docs/images/ui_after/ report_problem, report_problem_done, schedule, courses, course (reads only)
//   npm run screenshots -- --all              # -> docs/images/ui_after/ every page, People tabs, AI usage, Home on tablet and phone (reads only)
//   npm run screenshots -- --ui6              # -> docs/images/ui_after/ people, people_add, reminders, ai_checks, fairness, activity, demo (reads only)
//   npm run screenshots -- --ui4              # -> docs/images/ui_after/ action_needed, problem, problem_approved, making_options
//                                             #    (reads only; the making-options view is staged by answering its two requests in the browser)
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
const TOUR_KEY = 'training-optimiser.tour.v1'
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


// npm run screenshots -- --home: only Home, full page, to docs/images/ui_after/home.png. It only reads the API.
if (process.argv[2] === '--home') {
  const dir = join(images, 'ui_after')
  mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await page.addInitScript((k) => localStorage.setItem(k, 'done'), TOUR_KEY)
  await page.goto(base + '/')
  await page.getByRole('heading', { name: /^Good (morning|afternoon|evening)$/ }).waitFor({ timeout: 60000 })
  // Wait until every section has its data: the summary sentence, the attention list (or all clear) and this week.
  await page.waitForFunction(() => {
    const summary = document.querySelector('[data-testid=home-summary]')?.textContent ?? ''
    const attention = document.querySelector('[data-testid=attention-list], [data-testid=all-clear]')
    return summary && !summary.startsWith('Checking') && attention && document.querySelectorAll('[aria-busy=true]').length === 0
  }, undefined, { timeout: 60000 })
  await page.waitForTimeout(1500)
  await page.addStyleTag({ content: 'html, body, #root, #root > div { height: auto !important; overflow: visible !important; } main { overflow: visible !important; }' })
  await page.screenshot({ path: join(dir, 'home.png'), fullPage: true })
  await browser.close()
  console.log(`Saved ${join(dir, 'home.png')}`)
  process.exit(0)
}

// npm run screenshots -- --all: the full after set for the redesign report. Read-only: forms are opened and cancelled,
// nothing is typed into the AI and the demo clock is not moved.
if (process.argv[2] === '--all') {
  const dir = join(images, 'ui_after')
  mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const full = 'html, body, #root, #root > div { height: auto !important; overflow: visible !important; } main { overflow: visible !important; }'
  const firstId = async (path: string) => {
    const r = await fetch(base + path)
    if (!r.ok) return null
    const body = (await r.json()) as { items: { id: number }[] } | { id: number }[]
    return (Array.isArray(body) ? body : body.items)[0]?.id ?? null
  }
  const ready = await firstId('/api/alerts?status=plans_ready&limit=1')
  const done = await firstId('/api/alerts?status=approved&limit=1')
  const courses = (await (await fetch(base + '/api/tracking/courses')).json()) as { course_id: number; name: string }[]
  const course = courses.find((c) => c.name === 'First Aid') ?? courses[0]
  const sim = (await (await fetch(base + '/api/sim/state')).json()) as { now: string }
  type Shot = { name: string; path: string; fullPage?: boolean; width?: number; height?: number; open?: (p: Page) => Promise<void> }
  const shots: Shot[] = [
    { name: 'home.png', path: '/', fullPage: true },
    { name: 'action_needed.png', path: '/action-needed', fullPage: true },
    ...(ready ? [{ name: 'problem.png', path: `/action-needed/${ready}`, fullPage: true }] : []),
    ...(done ? [{ name: 'problem_approved.png', path: `/action-needed/${done}`, fullPage: true }] : []),
    { name: 'report_problem.png', path: '/report' },
    { name: 'schedule.png', path: `/schedule?from=${sim.now.slice(0, 10)}` },
    { name: 'courses.png', path: '/courses', fullPage: true },
    { name: 'course.png', path: `/courses/${course.course_id}`, fullPage: true },
    { name: 'people.png', path: '/people' },
    { name: 'people_trainers.png', path: '/people?tab=trainers' },
    { name: 'people_rooms.png', path: '/people?tab=rooms' },
    { name: 'people_courses.png', path: '/people?tab=courses' },
    { name: 'people_sessions.png', path: '/people?tab=sessions' },
    { name: 'people_add.png', path: '/people', open: async (p) => {
      await p.getByRole('button', { name: 'Add driver' }).click()
      await p.getByRole('dialog').getByText(/^Suggested: /).waitFor()
      await p.waitForTimeout(500)
    } },
    { name: 'reminders.png', path: '/reminders', fullPage: true },
    { name: 'ai_checks.png', path: '/ai-checks', fullPage: true },
    { name: 'fairness.png', path: '/ai-checks?tab=fairness', fullPage: true },
    { name: 'activity.png', path: '/activity' },
    { name: 'demo.png', path: '/demo' },
    { name: 'ai_usage.png', path: '/ai-usage', fullPage: true },
    { name: 'home_tablet.png', path: '/', width: 1024, height: 1366 },
    { name: 'home_phone.png', path: '/', width: 390, height: 844 },
  ]
  for (const s of shots) {
    const page = await browser.newPage({ viewport: { width: s.width ?? 1440, height: s.height ?? 900 }, reducedMotion: 'reduce' })
    await page.addInitScript((k) => localStorage.setItem(k, 'done'), TOUR_KEY)
    await page.goto(base + s.path)
    await page.waitForFunction(() => document.querySelectorAll('[aria-busy=true]').length === 0, undefined, { timeout: 60000 }).catch(() => {})
    if (s.path.startsWith('/schedule')) await page.locator('.fc-timegrid').waitFor({ timeout: 60000 })
    await page.waitForTimeout(1200)
    if (s.open) await s.open(page)
    if (s.fullPage) await page.addStyleTag({ content: full })
    await page.screenshot({ path: join(dir, s.name), fullPage: !!s.fullPage })
    console.log(`Saved ${join(dir, s.name)}`)
    await page.close()
  }
  await browser.close()
  process.exit(0)
}

// npm run screenshots -- --ui6: People and rooms (with the Add driver form open, never saved), Reminders, AI checks,
// Fairness, Activity history and Demo controls. It only reads: the form is closed with Cancel and the clock is not moved.
if (process.argv[2] === '--ui6') {
  const dir = join(images, 'ui_after')
  mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await page.addInitScript((k) => localStorage.setItem(k, 'done'), TOUR_KEY)
  const full = 'html, body, #root, #root > div { height: auto !important; overflow: visible !important; } main { overflow: visible !important; }'
  const settle = async () => {
    await page.waitForFunction(() => document.querySelectorAll('[aria-busy=true]').length === 0, undefined, { timeout: 60000 })
    await page.waitForTimeout(1200)
  }
  const shot = async (path: string, name: string, fullPage = true) => {
    await page.goto(base + path)
    await settle()
    if (fullPage) await page.addStyleTag({ content: full })
    await page.screenshot({ path: join(dir, name), fullPage })
    console.log(`Saved ${join(dir, name)}`)
  }
  await shot('/people', 'people.png', false)
  await page.getByRole('button', { name: 'Add driver' }).click()
  await page.getByRole('dialog').getByText(/^Suggested: /).waitFor()
  await page.waitForTimeout(500)
  await page.screenshot({ path: join(dir, 'people_add.png') })
  console.log(`Saved ${join(dir, 'people_add.png')}`)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await shot('/reminders', 'reminders.png')
  await shot('/ai-checks', 'ai_checks.png')
  await shot('/ai-checks?tab=fairness', 'fairness.png')
  await shot('/activity', 'activity.png', false)
  await shot('/demo', 'demo.png', false)
  await browser.close()
  process.exit(0)
}

// npm run screenshots -- --ui5: Report a problem, the Schedule and the Course pages. It only reads: the "done" shot
// opens a report that was already applied (from the history), and nothing is typed into the AI.
if (process.argv[2] === '--ui5') {
  const dir = join(images, 'ui_after')
  mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await page.addInitScript((k) => localStorage.setItem(k, 'done'), TOUR_KEY)
  const full = 'html, body, #root, #root > div { height: auto !important; overflow: visible !important; } main { overflow: visible !important; }'
  const settle = async () => {
    await page.waitForFunction(() => document.querySelectorAll('[aria-busy=true]').length === 0, undefined, { timeout: 60000 })
    await page.waitForTimeout(1200)
  }
  const save = async (name: string, fullPage = true) => {
    await page.addStyleTag({ content: full })
    await page.screenshot({ path: join(dir, name), fullPage })
    console.log(`Saved ${join(dir, name)}`)
  }
  await page.goto(base + '/report')
  await page.getByRole('button', { name: 'Trainer Ahmed is off sick next Tuesday' }).click()
  await settle()
  await page.screenshot({ path: join(dir, 'report_problem.png') })
  console.log(`Saved ${join(dir, 'report_problem.png')}`)
  const applied = page.getByTestId('history').getByRole('button').filter({ hasText: 'Applied' }).first()
  if (await applied.count()) {
    await applied.click()
    await page.getByTestId('report-card').waitFor()
    await settle()
    await page.getByTestId('report-card').screenshot({ path: join(dir, 'report_problem_done.png') })
    console.log(`Saved ${join(dir, 'report_problem_done.png')}`)
  } else console.log('No applied typed report in the history: report_problem_done.png skipped')
  const courses = (await (await fetch(base + '/api/tracking/courses')).json()) as { course_id: number; name: string }[]
  const firstAid = courses.find((c) => c.name === 'First Aid') ?? courses[0]
  const sim = (await (await fetch(base + '/api/sim/state')).json()) as { now: string }
  await page.goto(base + `/schedule?from=${sim.now.slice(0, 10)}`)
  await page.locator('.fc-timegrid').waitFor({ timeout: 60000 })
  await settle()
  await page.screenshot({ path: join(dir, 'schedule.png') })
  console.log(`Saved ${join(dir, 'schedule.png')}`)
  await page.goto(base + '/courses')
  await settle()
  await save('courses.png')
  await page.goto(base + `/courses/${firstAid.course_id}`)
  await settle()
  await save('course.png')
  await browser.close()
  process.exit(0)
}

// npm run screenshots -- --ui4: Action needed and the Problem page. Needs one problem with options ready and one with an
// option in use. It only reads the API; the making-options shot answers the two progress requests inside the browser.
if (process.argv[2] === '--ui4') {
  const dir = join(images, 'ui_after')
  mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await page.addInitScript((k) => localStorage.setItem(k, 'done'), TOUR_KEY)
  const full = 'html, body, #root, #root > div { height: auto !important; overflow: visible !important; } main { overflow: visible !important; }'
  type Alert = { id: number; status: string }
  const alerts = (await (await fetch(base + '/api/alerts?limit=100')).json()).items as Alert[]
  const ready = alerts.find((a) => a.status === 'plans_ready')
  const used = alerts.find((a) => a.status === 'approved')
  const shoot = async (path: string, name: string, wait: string) => {
    await page.goto(base + path)
    await page.locator(wait).first().waitFor({ timeout: 60000 })
    await page.waitForFunction(() => document.querySelectorAll('[aria-busy=true]').length === 0, undefined, { timeout: 60000 })
    await page.waitForTimeout(1200)
    await page.addStyleTag({ content: full })
    await page.screenshot({ path: join(dir, name), fullPage: true })
    console.log(`Saved ${join(dir, name)}`)
  }
  await shoot('/action-needed?show=all', 'action_needed.png', '[data-testid=problem-list]')
  if (ready) await shoot(`/action-needed/${ready.id}`, 'problem.png', '[data-testid=option-card]')
  else console.log('No problem with options ready: problem.png skipped')
  if (used) await shoot(`/action-needed/${used.id}`, 'problem_approved.png', '[data-testid=approved-lines]')
  else console.log('No problem with an option in use: problem_approved.png skipped')
  const open = alerts.find((a) => ['open', 'plans_ready', 'rejected', 'no_valid_plans'].includes(a.status))
  if (open) {
    const run = { id: 9999, alert_id: open.id, course_name: null, status: 'running', error: null, created_at: '', n_rounds: 1, n_specs: 5,
      n_plans_valid: 0, total_tokens: 0, duration_ms: null, llm_calls: 1, progress: { stage: 'solving', round: 1, solved: 3, total: 6 }, trace: [], outcome: null }
    await page.route(`**/api/planner/runs?alert_id=${open.id}*`, (r) => r.fulfill({ json: [run] }))
    await page.route('**/api/planner/runs/9999', (r) => r.fulfill({ json: run }))
    await page.goto(base + `/action-needed/${open.id}`)
    const making = page.getByTestId('making-options')
    await making.waitFor({ timeout: 60000 })
    await page.waitForTimeout(800)
    await making.locator('xpath=ancestor::*[@role="region"][1]').screenshot({ path: join(dir, 'making_options.png') })
    console.log(`Saved ${join(dir, 'making_options.png')}`)
  }
  await browser.close()
  process.exit(0)
}

// npm run screenshots -- --ui2: the UI-2 views (navigation, help panel, tour) to docs/images/ui_2/.
if (process.argv[2] === '--ui2') {
  const dir = join(images, 'ui_2')
  mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch({ channel: 'chrome' })
  const open = async (path: string, tour = false, width = 1440) => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
    if (!tour) await page.addInitScript((k) => localStorage.setItem(k, 'done'), TOUR_KEY)
    await page.goto(base + path)
    await page.locator('main h1').first().waitFor()
    await page.waitForTimeout(2000)
    return page
  }
  const shot = async (page: Page, name: string) => { await page.screenshot({ path: join(dir, `${name}.png`) }); console.log(`Saved ${name}.png`) }
  const ready = (await api<ListResponse<AlertRow>>('/api/alerts?status=plans_ready&limit=1')).items[0]
  let page = await open('/'); await shot(page, 'home'); await page.close()
  page = await open('/', false, 1100); await shot(page, 'home_narrow_icons'); await page.close()
  if (ready) { page = await open(`/action-needed/${ready.id}`); await shot(page, 'problem'); await page.close() }
  page = await open('/ai-checks'); await shot(page, 'ai_checks'); await page.close()
  page = await open('/'); await page.getByRole('button', { name: 'Help' }).click(); await page.waitForTimeout(500); await shot(page, 'help_panel'); await page.close()
  page = await open('/', true); await page.getByText('Step 1 of 5').waitFor(); await shot(page, 'tour_step_1')
  await page.getByRole('button', { name: 'Next' }).click(); await page.getByRole('button', { name: 'Next' }).click()
  await page.getByText('Step 3 of 5').waitFor(); await page.waitForTimeout(2500); await shot(page, 'tour_step_3_option'); await page.close()
  await browser.close()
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
  { name: 'master_data', path: '/people', tabs: ['Drivers', 'Trainers', 'Rooms', 'Courses', 'Sessions'] },
  { name: 'calendar', path: '/schedule' },
  { name: 'alerts', path: '/action-needed' },
  { name: 'alert_detail', path: ready ? `/action-needed/${ready.id}` : '/action-needed' },
  ...(approved ? [{ name: 'alert_approved', path: `/action-needed/${approved.id}` }] : []),
  waiting
    ? { name: 'disruptions', path: `/report?open=${waiting.id}` }
    : { name: 'disruptions', path: '/report', action: readMessage },
  { name: 'reminders', path: '/reminders' },
  { name: 'responsible_ai', path: '/ai-checks' },
  { name: 'fairness', path: '/ai-checks?tab=fairness' },
  { name: 'audit_log', path: '/activity' },
  { name: 'llm_usage', path: '/ai-usage' },
  { name: 'simulation', path: '/demo' },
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
  await page.addInitScript(() => localStorage.setItem(TOUR_KEY, 'done'))   // no first-visit tour in the shots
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
