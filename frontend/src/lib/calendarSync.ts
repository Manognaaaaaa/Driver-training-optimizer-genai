import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPost } from './api'
import { calendarSyncKeys } from './live'

export interface OutboxRow {
  id: number
  action: 'create' | 'update' | 'delete'
  status: 'pending' | 'done' | 'failed'
  attempts: number
  error: string | null
  note: string | null
  created_at: string
  processed_at: string | null
  course: string
  session_start: string
  session_status: string
  on_calendar: boolean
  event: { summary: string; location: string; description: string } | null
}

export interface Outbox {
  mode: 'live' | 'dry_run'
  reason: string | null
  counts: { pending: number; done: number; failed: number }
  items: OutboxRow[]
}

export interface SyncCounts {
  mode: 'live' | 'dry_run'
  done: number
  failed: number
  dry_run: number
  skipped: number
}

export const ACTION_LABELS: Record<OutboxRow['action'], string> = {
  create: 'Add event',
  update: 'Update event',
  delete: 'Remove event',
}

/** A trainer-friendly line for one outbox row. */
export function outboxStatusText(r: Pick<OutboxRow, 'status' | 'note' | 'attempts' | 'error'>): string {
  if (r.status === 'pending') return 'Waiting to send'
  if (r.status === 'failed') return `Failed after ${r.attempts} ${r.attempts === 1 ? 'try' : 'tries'}${r.error ? `: ${r.error}` : ''}`
  if (r.note === 'dry_run') return 'Dry run: logged, not sent'
  if (r.note?.startsWith('skipped')) return 'Skipped: the session was cancelled'
  return r.attempts > 1 ? `Sent after ${r.attempts} tries` : 'Sent'
}

/** "every 3 s": the autoplay speeds offered on the Simulation page. */
export const AUTOPLAY_SPEEDS = [1, 3, 5] as const

export function useOutbox() {
  return useQuery({
    queryKey: calendarSyncKeys.outbox(),
    queryFn: ({ signal }) => apiGet<Outbox>('/api/calendar/outbox?limit=8', signal),
  })
}

export function useSyncNow() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiPost<SyncCounts>('/api/calendar/sync', {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: calendarSyncKeys.outbox() }),
  })
}

/** Plain words for why calendar sync is a dry run (the API names the setting, which a trainer does not need to see). */
export function dryRunReason(reason: string | null | undefined): string {
  if (!reason) return ''
  if (reason.includes('CALENDAR_SYNC_ENABLED')) return 'sending to Google Calendar is switched off in the settings'
  if (reason.includes('GOOGLE_CALENDAR_ID')) return 'no Google calendar is chosen in the settings'
  if (reason.includes('service account')) return 'the Google sign-in file is missing'
  return reason
}
