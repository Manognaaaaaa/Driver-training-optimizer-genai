// Where the demo date sits in its year, for the strip on Demo controls. Pure: reads the date parts directly,
// so the browser's own time zone never shifts them (see lib/format).

import { dryRunReason, type Outbox } from './calendarSync'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export interface MonthTick {
  label: string
  /** Where the month starts, 0 to 1 along the year. */
  start: number
  /** How much of the year the month takes, 0 to 1. */
  width: number
  /** The month is over, is the current one, or is still to come. */
  state: 'past' | 'current' | 'future'
}

export interface YearProgress {
  year: number
  /** 1 on 1 January. */
  dayOfYear: number
  daysInYear: number
  daysLeft: number
  /** How much of the year has gone, 0 to 1: the end of today. */
  fraction: number
  months: MonthTick[]
}

const dayNumber = (y: number, m: number, d: number) => Date.UTC(y, m, d) / 86_400_000

export function yearProgress(nowIso: string): YearProgress {
  const [y, m, d] = nowIso.slice(0, 10).split('-').map(Number)
  const first = dayNumber(y, 0, 1)
  const daysInYear = dayNumber(y + 1, 0, 1) - first
  const dayOfYear = dayNumber(y, m - 1, d) - first + 1
  const months = MONTHS.map((label, i): MonthTick => {
    const start = (dayNumber(y, i, 1) - first) / daysInYear
    const width = (dayNumber(y, i + 1, 1) - dayNumber(y, i, 1)) / daysInYear
    return { label, start, width, state: i < m - 1 ? 'past' : i === m - 1 ? 'current' : 'future' }
  })
  return { year: y, dayOfYear, daysInYear, daysLeft: daysInYear - dayOfYear, fraction: dayOfYear / daysInYear, months }
}

/** Autoplay speeds as chips: seconds per demo day. */
export const SPEEDS = [
  { seconds: 5, label: 'Slow' },
  { seconds: 3, label: 'Normal' },
  { seconds: 1, label: 'Fast' },
] as const

export type SyncState = { tone: 'ok' | 'practice' | 'broken'; label: string; reason: string | null }

/** Google Calendar sync in one plain status. A live connection with failed sends counts as not working. */
export function syncState(o: Pick<Outbox, 'mode' | 'reason' | 'counts' | 'items'>): SyncState {
  if (o.mode === 'live' && o.counts.failed > 0) {
    const error = o.items.find((r) => r.status === 'failed' && r.error)?.error ?? null
    const n = o.counts.failed
    return { tone: 'broken', label: 'Not working', reason: error ?? `${n} ${n === 1 ? 'change' : 'changes'} could not be sent.` }
  }
  if (o.mode === 'live') return { tone: 'ok', label: 'Connected', reason: null }
  return { tone: 'practice', label: 'Practice mode, nothing is sent', reason: dryRunReason(o.reason) || null }
}
