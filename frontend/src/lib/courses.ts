// Courses in a manager's words: the order on the Courses list, the list's view, and the options used on a course.
import { optionTitle } from './options'
import { RISK_ORDER } from './risk'
import type { Alert, CourseRow, RiskLevel } from './tracking'

/** Most urgent first: behind, then watch, then too early, on track and met (the same order as Home). Keeps ties in place. */
export function byUrgency<T extends { risk_level: RiskLevel }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => RISK_ORDER.indexOf(a.risk_level) - RISK_ORDER.indexOf(b.risk_level))
}

export type CoursesView = 'cards' | 'table'

/** The Courses list view from the link: `?view=table` shows the table, anything else the cards. */
export function toView(value: string | null): CoursesView {
  return value === 'table' ? 'table' : 'cards'
}

/** What the server stores on a problem when a trainer uses one of its options. */
export interface ApprovedInfo {
  tag: string | null
  at: string
  p_hit_before: number
  p_hit_after: number
}

export interface UsedOption {
  alertId: number
  /** The option's name in plain words: "Best chance", "Fewest changes". */
  title: string
  at: string
  before: number
  after: number
}

function approvedInfo(a: Alert): ApprovedInfo | null {
  const ap = a.details.approved as Partial<ApprovedInfo> | null | undefined
  if (!ap || typeof ap !== 'object' || typeof ap.at !== 'string') return null
  return {
    tag: typeof ap.tag === 'string' ? ap.tag : null,
    at: ap.at,
    p_hit_before: Number(ap.p_hit_before ?? 0),
    p_hit_after: Number(ap.p_hit_after ?? 0),
  }
}

/** The problems on a course where an option was used, newest first. Problems with no option used are left out. */
export function usedOptions(alerts: Alert[]): UsedOption[] {
  const out: UsedOption[] = []
  for (const a of alerts) {
    const ap = approvedInfo(a)
    if (ap) out.push({ alertId: a.id, title: ap.tag ? optionTitle(ap.tag, 0) : 'An option', at: ap.at, before: ap.p_hit_before, after: ap.p_hit_after })
  }
  return out.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : y.alertId - x.alertId))
}

/** One sentence under the course name: where it stands and where it is likely to end up. */
export function courseSentence(c: Pick<CourseRow, 'attended' | 'target' | 'projected' | 'risk_level'>): string {
  const done = `${c.attended} of ${c.target} drivers have done this course this year`
  switch (c.risk_level) {
    case 'achieved': return `Target met: ${done}.`
    case 'insufficient_data': return `${done}. It is too early to tell where it will end up.`
    case 'high': return `${done}, and it is likely to fall short: about ${Math.round(c.projected)} by 31 Dec.`
    case 'medium': return `${done}. It may fall short: about ${Math.round(c.projected)} by 31 Dec.`
    default: return `${done}. It is on track for about ${Math.round(c.projected)} by 31 Dec.`
  }
}
