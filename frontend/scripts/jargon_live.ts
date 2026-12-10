// Live plain-language check: opens every page in a real browser and lists any banned word in the text on screen.
//
// The source test (src/guards/plainLanguage.test.ts) cannot see text that comes from the server, such as check
// names, activity entries or AI-written messages. This script reads what a person actually sees.
// Skipped: the AI usage page (allowed to be technical) and "How the AI made these" sections ([data-help-section]).
//
// Needs the API and the dev server running on the demo database (see scripts/screenshots.ts), then:
//   cd frontend
//   npm run jargon:live
// Exits with code 1 if anything is found.
import { chromium, type Page } from 'playwright'
import { findBanned } from './jargon_lib.ts'

const base = process.env.APP_URL ?? 'http://localhost:5173'

interface ListResponse<T> { items: T[] }

async function firstId(path: string): Promise<number | null> {
  const r = await fetch(base + path)
  if (!r.ok) return null
  const body = (await r.json()) as ListResponse<{ id: number }> | { id: number }[]
  const items = Array.isArray(body) ? body : body.items
  return items[0]?.id ?? null
}

const alertId = (await firstId('/api/alerts?status=plans_ready&limit=1')) ?? (await firstId('/api/alerts?limit=1'))
const courseId = await firstId('/api/courses')

const pages: [string, string][] = [
  ['Home', '/'],
  ['Action needed', '/action-needed'],
  ...(alertId ? [['A problem', `/action-needed/${alertId}`] as [string, string]] : []),
  ['Report a problem', '/report'],
  ['Schedule', '/schedule'],
  ['Courses', '/courses'],
  ...(courseId ? [['A course', `/courses/${courseId}`] as [string, string]] : []),
  ['People and rooms', '/people'],
  ['Reminders', '/reminders'],
  ['AI checks', '/ai-checks'],
  ['AI checks: fairness', '/ai-checks?tab=fairness'],
  ['Activity history', '/activity'],
  ['Demo controls', '/demo'],
]

async function visibleText(page: Page): Promise<string> {
  return page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-help-section]')) el.style.display = 'none'
    return document.body.innerText
  })
}

const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addInitScript(() => localStorage.setItem('training-optimiser.tour.v1', 'done'))
const page = await ctx.newPage()

let total = 0
for (const [name, path] of pages) {
  await page.goto(base + path)
  await page.locator('main h1').first().waitFor()
  await page.waitForFunction(() => !document.querySelector('main [role=status][aria-busy=true], main .animate-pulse'), null, { timeout: 15000 }).catch(() => {})
  await page.waitForTimeout(1500)
  const hits = (await visibleText(page))
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => l.toLowerCase() !== 'plan')   // the menu group "Plan"
    .map((l) => ({ l, words: findBanned(l) }))
    .filter((h) => h.words.length)
  total += hits.length
  console.log(`${hits.length ? 'x' : 'ok'}  ${name} (${path})`)
  for (const h of hits) console.log(`      [${h.words.join(', ')}]  ${h.l.slice(0, 160)}`)
}
await browser.close()
console.log(total ? `\n${total} line(s) with a banned word.` : '\nNo banned words on screen.')
process.exit(total ? 1 : 0)
