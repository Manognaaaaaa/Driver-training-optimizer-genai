// Problems (the API's alerts) in a manager's words: which list a problem belongs in, its headline and its next step.
import type { Alert, AlertStatus } from './tracking'

export type ProblemGroup = 'waiting' | 'progress' | 'done'
export type ProblemFilter = 'all' | ProblemGroup

export const FILTERS: { key: ProblemFilter; label: string }[] = [
  { key: 'waiting', label: 'Waiting for you' },
  { key: 'progress', label: 'In progress' },
  { key: 'done', label: 'Done' },
  { key: 'all', label: 'All' },
]

/** Waiting for you: needs options or a choice. In progress: options being made. Done: an option in use, or solved. */
export function problemGroup(status: AlertStatus): ProblemGroup {
  switch (status) {
    case 'planning': return 'progress'
    case 'approved':
    case 'resolved': return 'done'
    default: return 'waiting'
  }
}

/** A filter from the URL; anything unknown shows all. */
export function toFilter(value: string | null): ProblemFilter {
  if (value === null) return 'waiting'
  return FILTERS.some((f) => f.key === value) ? (value as ProblemFilter) : 'all'
}

export function matches(filter: ProblemFilter, status: AlertStatus): boolean {
  return filter === 'all' || problemGroup(status) === filter
}

const PROBLEM: Record<Alert['shortfall_type'], string> = {
  capacity_gap: 'there are not enough seats',
  attendance_gap: 'drivers are missing sessions',
  pool_gap: 'it is running out of drivers to train',
}

/** "Fuel Efficiency is behind: drivers are missing sessions." */
export function problemSentence(a: Pick<Alert, 'course_name' | 'risk_level' | 'shortfall_type'>): string {
  switch (a.risk_level) {
    case 'high': return `${a.course_name} is behind: ${PROBLEM[a.shortfall_type]}.`
    case 'medium': return `${a.course_name} needs watching: ${PROBLEM[a.shortfall_type]}.`
    case 'low': return `${a.course_name} is back on track.`
    case 'achieved': return `${a.course_name} has met its target.`
    default: return `${a.course_name} may miss its target: ${PROBLEM[a.shortfall_type]}.`
  }
}

/** The one button on a problem card. */
export function nextStep(status: AlertStatus): string {
  switch (status) {
    case 'plans_ready': return 'Choose an option'
    case 'no_valid_plans': return 'Try again'
    case 'planning': return 'See progress'
    case 'approved': return 'See what changed'
    case 'resolved': return 'Open'
    default: return 'Find options'
  }
}

/** Today's chance to hit the target: the newest number if it moved since the problem was opened. */
export function chanceNow(a: Pick<Alert, 'details'>): number | null {
  return a.details.latest?.p_hit ?? a.details.p_hit ?? null
}
