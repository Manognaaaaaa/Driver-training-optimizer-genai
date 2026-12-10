import { formatDate } from './format'
// The options on a problem, in a manager's words: verdict, recommended option, change lines, fairness, changes by day.
import type { RankedPlan } from './inbox'
import type { PlanAction, PlanScores } from './planner'
import { plain } from './wording'

export type Tone = 'success' | 'warning' | 'danger'

/** What the best option's chance after means, as one sentence with a colour. */
export function verdict(bestAfter: number): { tone: Tone; text: string } {
  if (bestAfter >= 0.8) return { tone: 'success', text: 'The best option should get this course to target.' }
  if (bestAfter >= 0.5) return { tone: 'warning', text: 'The best option gives a fair chance. The app will keep watching.' }
  return { tone: 'danger', text: 'No option gets this course safely to target. Using the best one still helps.' }
}

const TITLES: Record<string, string> = {
  'Highest chance of hitting target': 'Best chance',
  'Fewest changes': 'Fewest changes',
  Fairest: 'Fairest',
  'Strong alternative': 'Strong alternative',
}

/** The option's trade-off tag in plain words: "Best chance", "Fewest changes", "Fairest". */
export function optionTitle(tag: string | null | undefined, rank: number): string {
  if (!tag) return `Option ${rank}`
  return TITLES[tag] ?? plain(tag)
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export interface ChangeLine {
  kind: 'book' | 'move' | 'add'
  text: string
}

/** Up to three plain lines for what an option does. Lines with nothing to say are left out. */
export function changeLines(s: Pick<PlanScores, 'n_enrolls' | 'n_moves' | 'n_new_sessions'>): ChangeLine[] {
  const out: ChangeLine[] = []
  if (s.n_enrolls > 0) out.push({ kind: 'book', text: `Books ${count(s.n_enrolls, 'more driver', 'more drivers')}` })
  if (s.n_moves > 0) out.push({ kind: 'move', text: `Moves ${count(s.n_moves, 'driver', 'drivers')} to better times` })
  if (s.n_new_sessions > 0) out.push({ kind: 'add', text: `Adds ${count(s.n_new_sessions, 'session', 'sessions')}` })
  return out
}

const SHIFT_NAMES: Record<string, string> = { day: 'day shift', night: 'night shift', rotating: 'rotating shift' }

/** A group takes "most" changes at this share or more... */
export const FAIR_SHARE_LIMIT = 0.6
/** ...but only once an option makes at least this many changes; a handful of changes says nothing. */
export const FAIR_MIN_CHANGES = 6

/**
 * One sentence on how the changes are spread over shifts and depots. A quick check from the option's own counts;
 * the full check against each group's share of eligible drivers is on the AI checks page.
 */
export function fairnessLine(s: Pick<PlanScores, 'changes_by_shift' | 'changes_by_depot'>): { warning: boolean; text: string } {
  const worst = (groups: Record<string, number> | undefined) => {
    const entries = Object.entries(groups ?? {})
    const total = entries.reduce((t, [, n]) => t + n, 0)
    const [name, n] = entries.sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
    return { name, share: total ? n / total : 0, total }
  }
  const shift = worst(s.changes_by_shift)
  const depot = worst(s.changes_by_depot)
  if (shift.total >= FAIR_MIN_CHANGES && shift.share >= FAIR_SHARE_LIMIT) {
    return { warning: true, text: `Most changes fall on ${SHIFT_NAMES[shift.name] ?? shift.name}.` }
  }
  if (depot.total >= FAIR_MIN_CHANGES && depot.share >= FAIR_SHARE_LIMIT) {
    return { warning: true, text: `Most changes fall on drivers at ${depot.name}.` }
  }
  return { warning: false, text: 'Changes are spread fairly.' }
}

/** The option to point at: the highest chance after among options still open to choose with no fairness warning; otherwise the highest chance. */
export function recommendedOption(plans: RankedPlan[]): RankedPlan | null {
  const open = plans.filter((p) => p.status === 'proposed')
  const best = (list: RankedPlan[]) =>
    list.reduce<RankedPlan | null>((b, p) => (b === null || p.scores.p_hit_after > b.scores.p_hit_after || (p.scores.p_hit_after === b.scores.p_hit_after && p.rank < b.rank) ? p : b), null)
  return best(open.filter((p) => !fairnessLine(p.scores).warning)) ?? best(open)
}

const DAY = /\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "Mon 25 May" for an action: from a new session's start, else from the date in its session text. Null if none. */
export function actionDay(a: PlanAction & { start?: string }): string | null {
  if (a.start) {
    const [y, m, d] = a.start.slice(0, 10).split('-').map(Number)
    return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`
  }
  for (const text of [a.to, a.label, a.text]) {
    const hit = text?.match(DAY)
    if (hit) return hit[0]
  }
  return null
}

function dayOrder(day: string): number {
  const [, d, mon] = day.split(' ')
  return MONTHS.indexOf(mon) * 100 + Number(d)
}

/** The changes grouped by the day of the session they touch, earliest first; changes with no date go last under "Other changes". */
export function groupByDay(actions: PlanAction[]): { day: string; actions: PlanAction[] }[] {
  const groups = new Map<string, PlanAction[]>()
  for (const a of actions) {
    const day = actionDay(a) ?? 'Other changes'
    groups.set(day, [...(groups.get(day) ?? []), a])
  }
  return [...groups.entries()]
    .map(([day, list]) => ({ day, actions: list }))
    .sort((a, b) => (a.day === 'Other changes' ? 1 : b.day === 'Other changes' ? -1 : dayOrder(a.day) - dayOrder(b.day)))
}

const pctInt = (p: number) => Math.round(p * 100)

/** The chance the options were made against: every option of one search shares the same "before". */
export function chanceWhenMade(plans: { scores: { p_hit_before: number } }[]): number | null {
  return plans.length ? plans[0].scores.p_hit_before : null
}

/** "These options were made on Thu 14 May, when the chance was 8%. It is now 14%." Null when the chance has not moved. */
export function outOfDateText(made: number | null, now: number | null, madeOn: string | null): string | null {
  if (made === null || now === null || pctInt(made) === pctInt(now)) return null
  return `These options were made ${madeOn ? `on ${formatDate(madeOn)}` : 'earlier'}, when the chance was ${pctInt(made)}%. It is now ${pctInt(now)}%.`
}
