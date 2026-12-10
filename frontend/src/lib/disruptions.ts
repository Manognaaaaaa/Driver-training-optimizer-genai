import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BadgeTone } from '../components/ui'
import { apiGet, apiPost } from './api'

export type DisruptionStatus = 'parsed' | 'needs_confirmation' | 'applied' | 'rejected' | 'failed'
export type EventType = 'trainer_absent' | 'room_closed' | 'session_cancelled' | 'driver_absent' | 'other'
export type EventStatus = 'resolved' | 'needs_confirmation' | 'unresolved' | 'unsupported' | 'skipped'
export type TimeOfDay = 'morning' | 'afternoon' | 'evening'

export interface Candidate {
  key: number
  label: string
  score: number
}

export interface AffectedSession {
  key: number
  label: string
  course: string
  trainer: string
  room: string
  start: string
  booked: number
  within_lead_time: boolean
}

export interface DisruptionEventView {
  index: number
  event_type: EventType
  status: EventStatus
  match: { status: string; query: string | null; chosen: { key: number; label: string } | null; candidates: Candidate[] } | null
  entity: { key: number; label: string } | null
  start_date: string | null
  end_date: string | null
  time_of_day?: TimeOfDay | null
  sessions: AffectedSession[]
  session_candidates: AffectedSession[]
  n_sessions: number
  n_bookings: number
  summary: string
  effect: string
  message: string | null
  warnings: string[]
}

export interface Disruption {
  id: number
  source: 'simulator' | 'typed'
  manual: boolean
  raw_text: string | null
  event_type: string
  status: DisruptionStatus
  created_at: string | null
  sim_time: string | null
  events: DisruptionEventView[]
  parse: { provider?: string | null; model?: string | null; tokens?: number; latency_ms?: number; cache_hit?: boolean } | null
  error: string | null
  applied: { cancelled_sessions: number; cancelled_bookings: number; absences: number; blocks: number } | null
  alerts: { course: string; change: string | null; alert_status: string | null; risk_level: string | null }[]
}

export interface DisruptionPage {
  items: Disruption[]
  total: number
  limit: number
  offset: number
}

/** What the trainer picked for one event before confirming. */
export interface EventPick {
  key?: number
  session_keys?: number[]
  skip?: boolean
}

export interface Choice extends EventPick {
  index: number
}

export interface ManualInput {
  event_type: Exclude<EventType, 'other'>
  trainer_id?: number
  room_id?: number
  driver_id?: number
  session_id?: number
  start_date?: string
  end_date?: string
  time_of_day?: TimeOfDay
  note?: string
}

// ---- labels

/** Clicking one fills the box, so a first-time user sees what kind of message works. */
export const EXAMPLES = ['Trainer Ahmed is off sick next Tuesday', 'Room 2 at Al Quoz is closed on Thursday',
  'Cancel the First Aid session on Monday at 9', 'Ravi Kumar is on leave until the 20th']

export const STATUS_INFO: Record<DisruptionStatus, { label: string; tone: BadgeTone }> = {
  parsed: { label: 'Ready to confirm', tone: 'accent' },
  needs_confirmation: { label: 'Needs your check', tone: 'warning' },
  applied: { label: 'Applied', tone: 'success' },
  rejected: { label: 'Discarded', tone: 'neutral' },
  failed: { label: 'Not understood', tone: 'danger' },
}

export const EVENT_LABELS: Record<EventType, string> = {
  trainer_absent: 'Trainer away',
  room_closed: 'Room closed',
  session_cancelled: 'Session cancelled',
  driver_absent: 'Driver away',
  other: 'Other',
}

export const SOURCE_LABELS: Record<Disruption['source'], string> = { typed: 'Typed', simulator: 'Demo clock' }

export function sourceLabel(d: { source: Disruption['source']; manual: boolean }): string {
  return d.source === 'typed' && d.manual ? 'Manual form' : SOURCE_LABELS[d.source]
}

/** One line for the history list: the events' summaries joined. */
export function disruptionSummary(d: Pick<Disruption, 'events' | 'raw_text' | 'error'>): string {
  if (d.events.length === 0) return d.raw_text ?? d.error ?? 'Nothing understood'
  return d.events.map((e) => e.summary).join(' | ')
}

// ---- deciding ---------------------------------------------------------------------------------

/** Scores at or above this, leading the next by at least CLEAR_LEAD, count as found: no picker. */
export const CLEAR_SCORE = 90
export const CLEAR_LEAD = 10

/** The candidate to use without asking, when the match is clear (one strong candidate, well ahead of the rest). */
export function clearMatch(e: Pick<DisruptionEventView, 'match' | 'status'>): Candidate | null {
  // Only a name the server is still asking about; an unresolved item (e.g. no session that day) is never "found".
  if (e.status !== 'needs_confirmation' || !e.match || e.match.status === 'resolved') return null
  const [top, next] = [...e.match.candidates].sort((a, b) => b.score - a.score)
  if (!top || top.score < CLEAR_SCORE) return null
  return !next || top.score - next.score >= CLEAR_LEAD ? top : null
}

/** What the trainer still has to do for this event, or null when it can be applied as it is. */
export function pendingReason(e: DisruptionEventView, pick: EventPick | undefined): string | null {
  if (pick?.skip || e.status === 'skipped') return null
  if (e.status === 'resolved') return null
  if (e.status === 'unsupported') return 'Skip this event, or use the form instead.'
  if (nothingFound(e)) return 'Nothing matches. Skip this event.'
  if (e.session_candidates.length > 0) {
    return pick?.session_keys?.length ? null : 'Pick the session to cancel.'
  }
  if (e.match && e.match.candidates.length > 0) {
    return pick?.key !== undefined || clearMatch(e) ? null : 'Pick the right match.'
  }
  return 'Nothing matches. Skip this event.'
}

export function canConfirm(events: DisruptionEventView[], picks: Record<number, EventPick>): boolean {
  return confirmBlocker(events, picks) === null
}

/** Why "Confirm and apply" is not ready yet, naming the item: "Pick a session for item 1 first." Null when ready. */
export function confirmBlocker(events: DisruptionEventView[], picks: Record<number, EventPick>): string | null {
  const many = events.length > 1
  for (const [i, e] of events.entries()) {
    const reason = pendingReason(e, picks[e.index])
    if (reason === null) continue
    const item = many ? ` for item ${i + 1}` : ''
    if (nothingFound(e)) return many ? `Skip item ${i + 1} first: nothing matches it.` : 'Nothing on the schedule matches, so there is nothing to apply.'
    if (e.session_candidates.length > 0) return `Pick a session${item} first.`
    if (e.match && e.match.candidates.length > 0) return `Pick the right match${item} first.`
    return `Skip item ${i + 1} first: nothing matches it.`
  }
  const applied = events.filter((e) => !(picks[e.index]?.skip || e.status === 'skipped'))
  return applied.length > 0 ? null : 'Every item is skipped, so there is nothing to apply.'
}

/** The picks to send, in order. A clear match the trainer did not change is sent as their pick. */
export function buildChoices(picks: Record<number, EventPick>, events: DisruptionEventView[] = []): Choice[] {
  const all: Record<number, EventPick> = {}
  for (const e of events) {
    const clear = clearMatch(e)
    if (clear && e.session_candidates.length === 0) all[e.index] = { key: clear.key }
  }
  Object.assign(all, picks)
  return Object.entries(all)
    .map(([i, p]) => ({ index: Number(i), ...p }))
    .filter((c) => c.skip || c.key !== undefined || (c.session_keys?.length ?? 0) > 0)
    .sort((a, b) => a.index - b.index)
}

/** True when nothing could be matched at all: shown as a friendly note, not an error. */
export function nothingFound(e: Pick<DisruptionEventView, 'status' | 'session_candidates' | 'match'>): boolean {
  if (e.status !== 'unresolved' || e.session_candidates.length > 0) return false
  // Either no name matched, or the name matched (e.g. the course) but nothing is scheduled then.
  return (e.match?.candidates.length ?? 0) === 0 || e.match?.status === 'resolved'
}

/** The session ids a report touched, for "See it on the schedule". */
export function affectedSessionIds(d: Pick<Disruption, 'events'>): number[] {
  return [...new Set(d.events.flatMap((e) => (e.status === 'skipped' ? [] : e.sessions.map((s) => s.key))))].sort((a, b) => a - b)
}

const WHO: Record<EventType, string> = {
  trainer_absent: 'Trainer', room_closed: 'Room', session_cancelled: 'Session', driver_absent: 'Driver', other: 'What',
}

/** One event as labelled facts for the sentence card: who or what, when, and the knock-on effect. */
export function eventFacts(e: DisruptionEventView, formatDay: (iso: string) => string): { label: string; value: string; kind: 'who' | 'when' | 'effect' }[] {
  const facts: { label: string; value: string; kind: 'who' | 'when' | 'effect' }[] = []
  const name = e.entity?.label ?? e.match?.chosen?.label ?? clearMatch(e)?.label ?? e.match?.query
  if (name && e.event_type !== 'session_cancelled') facts.push({ label: WHO[e.event_type], value: name, kind: 'who' })
  if (e.start_date) {
    const end = e.end_date && e.end_date !== e.start_date ? ` to ${formatDay(e.end_date)}` : ''
    const part = e.time_of_day ? ` (${e.time_of_day})` : ''
    facts.push({ label: e.event_type === 'room_closed' ? 'Closed' : e.event_type === 'session_cancelled' ? 'When' : 'Off', value: `${formatDay(e.start_date)}${end}${part}`, kind: 'when' })
  }
  if (e.n_sessions > 0) {
    facts.push({ label: 'Affects', value: `${e.n_sessions} session${e.n_sessions === 1 ? '' : 's'}, ${e.n_bookings} booking${e.n_bookings === 1 ? '' : 's'}`, kind: 'effect' })
  } else if (e.status === 'resolved') {
    facts.push({ label: 'Affects', value: 'No sessions affected', kind: 'effect' })
  }
  return facts
}

/** "First Aid, Sun 24 May 09:00, Room 2 Al Quoz, 14 booked" */
export function sessionChoiceText(s: Pick<AffectedSession, 'label' | 'room' | 'booked' | 'trainer'>): string {
  return `${s.label}, ${s.room}, with ${s.trainer}, ${s.booked} booked`
}

export function matchPercent(score: number): string {
  return `${Math.round(score)}% match`
}

export function appliedText(d: Disruption): string {
  const a = d.applied
  if (!a) return 'Done.'
  if (!a.cancelled_sessions && !a.cancelled_bookings) {
    return `Done. No sessions needed to change${a.absences ? `; ${a.absences} absence${a.absences === 1 ? '' : 's'} recorded` : ''}.`
  }
  const parts = [`${a.cancelled_sessions} session${a.cancelled_sessions === 1 ? '' : 's'} cancelled`,
    `${a.cancelled_bookings} booking${a.cancelled_bookings === 1 ? '' : 's'} cancelled`]
  if (a.absences) parts.push(`${a.absences} absence${a.absences === 1 ? '' : 's'} recorded`)
  return `Done. ${parts.join(', ')}. The expected totals have been updated.`
}

// ---- hooks ------------------------------------------------------------------------------------

export const disruptionKeys = {
  all: ['disruptions'] as const,
  list: (params: Record<string, string | number | undefined>) => ['disruptions', 'list', params] as const,
  one: (id: number) => ['disruptions', 'one', id] as const,
}

export function useDisruptions(params: { status?: string; source?: string; limit?: number; offset?: number }) {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v))
  return useQuery({
    queryKey: disruptionKeys.list(params),
    queryFn: ({ signal }) => apiGet<DisruptionPage>(`/api/disruptions?${qs.toString()}`, signal),
  })
}

export function useParse() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => apiPost<Disruption>('/api/disruptions/parse', { text }),
    onSuccess: () => qc.invalidateQueries({ queryKey: disruptionKeys.all }),
  })
}

export function useManual() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: ManualInput) => apiPost<Disruption>('/api/disruptions/manual', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: disruptionKeys.all }),
  })
}

// Applying cancels sessions and bookings and refreshes alerts, so every query is refreshed.
export function useConfirm() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, choices }: { id: number; choices: Choice[] }) =>
      apiPost<Disruption>(`/api/disruptions/${id}/confirm`, { choices }),
    onSuccess: () => qc.invalidateQueries(),
  })
}

/**
 * Discard a report. Optimistic: the history shows it as discarded at once (nothing on the schedule changes, so this
 * is safe to show early); if the server refuses, the lists are put back as they were.
 */
export function useReject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => apiPost<Disruption>(`/api/disruptions/${id}/reject`, {}),
    onMutate: async (id: number) => {
      const lists = { queryKey: [...disruptionKeys.all, 'list'] }
      await qc.cancelQueries(lists)
      const before = qc.getQueriesData<{ items: Disruption[] }>(lists)
      qc.setQueriesData<{ items: Disruption[] }>(lists, (page) =>
        page && { ...page, items: page.items.map((x) => (x.id === id ? { ...x, status: 'rejected' as const } : x)) })
      return { before }
    },
    onError: (_err, _id, ctx) => ctx?.before.forEach(([key, data]) => qc.setQueryData(key, data)),
    onSettled: () => qc.invalidateQueries({ queryKey: disruptionKeys.all }),
  })
}

export async function fetchDisruption(id: number): Promise<Disruption> {
  return apiGet<Disruption>(`/api/disruptions/${id}`)
}
