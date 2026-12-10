// "This week" on Home: the last 7 demo days of the activity history, as plain sentences.
import { useQueries } from '@tanstack/react-query'
import { apiGet } from './api'
import type { AuditPage, AuditRow } from './audit'

/** The actions the feed shows, in the API's words. */
export const FEED_ACTIONS = ['plan_approved', 'disruption_applied', 'reminders_sent', 'session_created'] as const
export type FeedKind = 'option' | 'report' | 'reminders' | 'sessions'

export interface FeedItem {
  key: string
  kind: FeedKind
  text: string
  /** The demo date it happened ("2026-05-19"). */
  day: string
  /** "today", "yesterday", "3 days ago" */
  ago: string
}

export const FEED_DAYS = 7
export const FEED_LIMIT = 8

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/** Whole days from `iso` to `now`, both read as demo dates. */
export function daysBetween(iso: string, now: string): number {
  return dayNumber(now) - dayNumber(iso)
}

/** "today", "yesterday", "3 days ago" */
export function relativeDay(iso: string, now: string): string {
  const d = daysBetween(iso, now)
  if (d <= 0) return 'today'
  if (d === 1) return 'yesterday'
  return `${d} days ago`
}

/** "YYYY-MM-DD" `days` before the demo date, for the API's `from` filter. */
export function daysBefore(now: string, days: number): string {
  return new Date((dayNumber(now) - days) * 86_400_000).toISOString().slice(0, 10)
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const count = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`

export function optionText(r: AuditRow, courseByAlert: Map<number, string>): string {
  const alertId = typeof r.details.alert_id === 'number' ? r.details.alert_id : null
  const course = alertId !== null ? courseByAlert.get(alertId) : undefined
  const added: string[] = []
  const sessions = num(r.details.sessions_created)
  const bookings = num(r.details.bookings)
  const moves = num(r.details.moves)
  if (sessions) added.push(count(sessions, 'session', 'sessions'))
  if (bookings) added.push(count(bookings, 'booking', 'bookings'))
  const what = added.length ? `${added.join(' and ')} added` : ''
  const moved = moves ? count(moves, 'booking moved', 'bookings moved') : ''
  const tail = [what, moved].filter(Boolean).join(', ')
  return `You chose an option for ${course ?? 'a course'}${tail ? `: ${tail}` : ''}.`
}

export function reportText(r: AuditRow): string {
  const parts: string[] = []
  const sessions = num(r.details.cancelled_sessions)
  const bookings = num(r.details.cancelled_bookings)
  const absences = num(r.details.absences)
  if (sessions) parts.push(count(sessions, 'session cancelled', 'sessions cancelled'))
  if (bookings) parts.push(count(bookings, 'booking cancelled', 'bookings cancelled'))
  if (absences) parts.push(count(absences, 'absence added', 'absences added'))
  return parts.length ? `A problem report was applied: ${parts.join(', ')}.` : 'A problem report was applied. Nothing had to be cancelled.'
}

/**
 * Feed items for the last 7 demo days, newest first, at most 8.
 * Sessions added by a chosen option are already in that option's sentence, so only other new sessions
 * are counted, one line per day.
 */
export function weekFeed(rows: AuditRow[], courseByAlert: Map<number, string>, now: string): FeedItem[] {
  const recent = rows.filter((r) => {
    if (!r.sim_time) return false
    const d = daysBetween(r.sim_time, now)
    return d >= 0 && d < FEED_DAYS
  })
  const items: (FeedItem & { order: number })[] = []
  const sessionsByDay = new Map<string, number>()
  for (const r of recent) {
    const day = r.sim_time!.slice(0, 10)
    const base = { day, ago: relativeDay(day, now), order: r.id }
    switch (r.action) {
      case 'plan_approved':
        items.push({ ...base, key: `option-${r.id}`, kind: 'option', text: optionText(r, courseByAlert) })
        break
      case 'disruption_applied':
        items.push({ ...base, key: `report-${r.id}`, kind: 'report', text: reportText(r) })
        break
      case 'reminders_sent': {
        const drivers = num(r.details.treatment)
        if (drivers > 0) items.push({ ...base, key: `reminders-${r.id}`, kind: 'reminders', text: `Reminders sent to ${count(drivers, 'driver', 'drivers')}.` })
        break
      }
      case 'session_created':
        if (r.details.source !== 'plan') sessionsByDay.set(day, (sessionsByDay.get(day) ?? 0) + 1)
        break
    }
  }
  for (const [day, n] of sessionsByDay) {
    const lastId = Math.max(...recent.filter((r) => r.action === 'session_created' && r.sim_time!.startsWith(day)).map((r) => r.id))
    items.push({ key: `sessions-${day}`, kind: 'sessions', text: `${count(n, 'session', 'sessions')} added.`, day, ago: relativeDay(day, now), order: lastId })
  }
  return items
    .sort((a, b) => (a.day === b.day ? b.order - a.order : a.day < b.day ? 1 : -1))
    .slice(0, FEED_LIMIT)
    .map(({ order: _order, ...item }) => item)
}

/** The audit rows for the feed: one small request per action, filtered to the last 7 demo days. */
export function useWeekRows(now: string | undefined) {
  const from = now ? daysBefore(now, FEED_DAYS - 1) : ''
  const to = now ? now.slice(0, 10) : ''
  const results = useQueries({
    queries: FEED_ACTIONS.map((action) => ({
      queryKey: ['audit', 'week', action, from, to],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        apiGet<AuditPage>(`/api/audit?action=${action}&from=${from}&to=${to}&limit=50`, signal),
      enabled: Boolean(now),
    })),
  })
  return {
    rows: results.flatMap((r) => r.data?.items ?? []),
    isPending: results.some((r) => r.isPending),
    isError: results.some((r) => r.isError),
    refetch: () => results.forEach((r) => void r.refetch()),
  }
}
