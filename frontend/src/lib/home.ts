// The Home page's words: the greeting and the one-sentence summary at the top.
import type { RiskLevel } from './tracking'

/** "Good morning" / "Good afternoon" / "Good evening" from the demo time ("2026-05-21T09:00:00"). */
export function greeting(now: string): string {
  const hour = Number(now.split('T')[1]?.slice(0, 2) ?? 9)
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export interface WaitingCounts {
  /** Problems with options ready for a choice. */
  decide: number
  /** Problem reports waiting for a check. */
  check: number
  /** Problems where no option worked under the rules. */
  stuck: number
}

/** "a, b and c" */
export function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

const one = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`

/**
 * One or two short sentences that answer "are we OK, and what do I need to do?", for example
 * "2 of 6 courses are behind and 1 to watch. 1 needs your decision and 1 problem report needs a check."
 */
export function homeSummary(courses: number, byRisk: Partial<Record<RiskLevel, number>>, waiting: WaitingCounts): string {
  const behind = byRisk.high ?? 0
  const watch = byRisk.medium ?? 0

  let health: string
  if (behind === 0 && watch === 0) {
    health = courses === 1 ? 'The course is on track.' : `All ${courses} courses are on track.`
  } else if (behind === 0) {
    health = `${watch} of ${courses} courses ${watch === 1 ? 'needs' : 'need'} watching.`
  } else {
    health = `${behind} of ${courses} courses ${behind === 1 ? 'is' : 'are'} behind${watch > 0 ? ` and ${watch} to watch` : ''}.`
  }

  const todo: string[] = []
  if (waiting.decide > 0) todo.push(`${waiting.decide} ${waiting.decide === 1 ? 'needs' : 'need'} your decision`)
  if (waiting.check > 0) todo.push(`${one(waiting.check, 'problem report needs', 'problem reports need')} a check`)
  if (waiting.stuck > 0) todo.push(`${waiting.stuck} ${waiting.stuck === 1 ? 'has' : 'have'} no workable option`)
  const action = todo.length === 0 ? 'Nothing needs you right now.' : `${capitalise(joinAnd(todo))}.`

  return `${health} ${action}`
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * Where all courses together are likely to end up by 31 Dec: the per-course expected totals and ranges added up.
 * Adding the ends of each range gives a slightly wider range than the true one, which is fine for a shaded "likely" area.
 */
export function allCoursesRange(rows: { projected: number; low: number; high: number }[]): { projected: number; low: number; high: number } {
  return rows.reduce(
    (t, r) => ({ projected: t.projected + r.projected, low: t.low + r.low, high: t.high + r.high }),
    { projected: 0, low: 0, high: 0 },
  )
}
