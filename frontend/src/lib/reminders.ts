import { useQuery } from '@tanstack/react-query'
import { apiGet } from './api'
import type { BadgeTone } from '../components/ui/Badge'

export type ReminderGroup = 'treatment' | 'control'
export type ReminderOutcome = 'attended' | 'no_show' | 'upcoming' | 'cancelled'

export interface GroupStats {
  count: number
  attended: number
  no_show: number
  upcoming: number
  cancelled: number
  finished: number
  show_up_rate: number | null
}

export interface Difference {
  difference: number
  low: number
  high: number
  se: number
}

export interface WeekBatch {
  week: string | null
  candidates: number
  treatment: number
  control: number
  llm: number
  template: number
  llm_calls: number
  failed_calls: number
  tokens: number
  tokens_per_batch: number[]
}

export interface ReminderSummary {
  groups: Record<ReminderGroup, GroupStats>
  difference: Difference | null
  configured_effect: number
  threshold: number
  messages: { llm: number; template: number }
  weeks: WeekBatch[]
}

export interface ReminderRow {
  id: number
  group: ReminderGroup
  status: string
  source: 'llm' | 'template' | null
  text: string | null
  predicted_show_up: number | null
  week: string | null
  sim_time: string | null
  driver: { name: string; employee_code: string; shift: string }
  course: string
  session_start: string
  outcome: ReminderOutcome
}

export interface ReminderPage {
  items: ReminderRow[]
  total: number
  limit: number
  offset: number
}

export const OUTCOME_LABELS: Record<ReminderOutcome, string> = {
  attended: 'Attended',
  no_show: 'Did not show',
  upcoming: 'Not happened yet',
  cancelled: 'Cancelled',
}

export const OUTCOME_TONES: Record<ReminderOutcome, BadgeTone> = {
  attended: 'success',
  no_show: 'danger',
  upcoming: 'neutral',
  cancelled: 'warning',
}

export const GROUP_LABELS: Record<ReminderGroup, string> = {
  treatment: 'Got a reminder',
  control: 'No reminder (for comparison)',
}

/** A 0-1 rate as "72.4%", or a dash when nothing has finished yet. */
export function formatRate(rate: number | null): string {
  return rate === null ? '-' : `${(rate * 100).toFixed(1)}%`
}

/** A difference in show-up as signed percentage points: "+8.1 points". */
export function formatPoints(value: number): string {
  const p = value * 100
  const sign = p > 0 ? '+' : p < 0 ? '−' : ''
  return `${sign}${Math.abs(p).toFixed(1)} points`
}

/** "+8.1 points (95% range −2.0 to +18.2)" */
export function formatInterval(d: Difference): string {
  return `${formatPoints(d.difference)} (95% range ${formatPoints(d.low).replace(' points', '')} to ${formatPoints(d.high)})`
}

/** Plain words on what the interval says. */
export function intervalVerdict(d: Difference | null, configured: number): string {
  if (!d) return 'Not enough finished sessions in both groups yet to measure a difference.'
  const covers = d.low <= configured && configured <= d.high
  const aboveZero = d.low > 0
  const parts = [aboveZero ? 'Drivers who got a reminder showed up more often, and the range is above zero.'
    : 'The range still includes zero, so this many sessions cannot yet rule out no effect.']
  parts.push(covers ? 'The configured effect is inside the range.' : 'The configured effect is outside the range.')
  return parts.join(' ')
}

export function useReminderSummary() {
  return useQuery({
    queryKey: ['reminders', 'summary'],
    queryFn: ({ signal }) => apiGet<ReminderSummary>('/api/reminders/summary', signal),
  })
}

export function useReminders(params: { limit: number; offset: number; group?: string; outcome?: string }) {
  const q = new URLSearchParams({ limit: String(params.limit), offset: String(params.offset) })
  if (params.group) q.set('group', params.group)
  if (params.outcome) q.set('outcome', params.outcome)
  return useQuery({
    queryKey: ['reminders', 'list', params],
    queryFn: ({ signal }) => apiGet<ReminderPage>(`/api/reminders?${q}`, signal),
  })
}
