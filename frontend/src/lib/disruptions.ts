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

// ---- labels -----------------------------------------------------------------------------------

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

/** What the trainer still has to do for this event, or null when it can be applied as it is. */
export function pendingReason(e: DisruptionEventView, pick: EventPick | undefined): string | null {
  if (pick?.skip || e.status === 'skipped') return null
  if (e.status === 'resolved') return null
  if (e.status === 'unsupported') return 'Skip this event, or use the manual form.'
  if (e.session_candidates.length > 0) {
    return pick?.session_keys?.length ? null : 'Pick the session to cancel.'
  }
  if (e.match && e.match.candidates.length > 0) {
    return pick?.key !== undefined ? null : 'Pick the right match.'
  }
  return 'Nothing matches. Skip this event.'
}

export function canConfirm(events: DisruptionEventView[], picks: Record<number, EventPick>): boolean {
  const ready = events.filter((e) => pendingReason(e, picks[e.index]) === null)
  const applied = ready.filter((e) => !(picks[e.index]?.skip || e.status === 'skipped'))
  return ready.length === events.length && applied.length > 0
}

export function buildChoices(picks: Record<number, EventPick>): Choice[] {
  return Object.entries(picks)
    .map(([i, p]) => ({ index: Number(i), ...p }))
    .filter((c) => c.skip || c.key !== undefined || (c.session_keys?.length ?? 0) > 0)
    .sort((a, b) => a.index - b.index)
}

export function matchPercent(score: number): string {
  return `${Math.round(score)}% match`
}

export function appliedText(d: Disruption): string {
  const a = d.applied
  if (!a) return 'Applied.'
  const parts = [`${a.cancelled_sessions} session${a.cancelled_sessions === 1 ? '' : 's'} cancelled`,
    `${a.cancelled_bookings} booking${a.cancelled_bookings === 1 ? '' : 's'} cancelled`]
  if (a.absences) parts.push(`${a.absences} absence${a.absences === 1 ? '' : 's'} recorded`)
  return `Applied: ${parts.join(', ')}${d.alerts.length ? ', alerts updated' : ''}.`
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

export function useReject() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => apiPost<Disruption>(`/api/disruptions/${id}/reject`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: disruptionKeys.all }),
  })
}

export async function fetchDisruption(id: number): Promise<Disruption> {
  return apiGet<Disruption>(`/api/disruptions/${id}`)
}
