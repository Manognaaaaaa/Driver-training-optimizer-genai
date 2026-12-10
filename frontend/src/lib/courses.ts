// Courses in a manager's words: the order on the Courses list, the list's view.
import { RISK_ORDER } from './risk'
import type { RiskLevel } from './tracking'

/** Most urgent first: behind, then watch, then too early, on track and met (the same order as Home). Keeps ties in place. */
export function byUrgency<T extends { risk_level: RiskLevel }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => RISK_ORDER.indexOf(a.risk_level) - RISK_ORDER.indexOf(b.risk_level))
}

export type CoursesView = 'cards' | 'table'

/** The Courses list view from the link: `?view=table` shows the table, anything else the cards. */
export function toView(value: string | null): CoursesView {
  return value === 'table' ? 'table' : 'cards'
}
