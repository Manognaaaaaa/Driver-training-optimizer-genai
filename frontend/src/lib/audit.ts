import { useQuery } from '@tanstack/react-query'
import { API_URL, apiGet } from './api'

export interface AuditRow {
  id: number
  actor: string
  action: string
  entity_type: string | null
  entity_id: number | null
  details: Record<string, unknown>
  sim_time: string | null
  created_at: string
}

export interface AuditPage {
  items: AuditRow[]
  total: number
  limit: number
  offset: number
}

export interface AuditFilters {
  actor?: string
  action?: string
  entity_type?: string
  from?: string
  to?: string
}

export interface TimelineStep {
  key: string
  title: string
  summary: string
  at: string | null
  state: 'done' | 'warn' | 'skip' | 'pending'
  details: Record<string, unknown>
}

export interface RunTimeline {
  run_id: number
  alert_id: number
  course: string | null
  status: string
  total_tokens: number
  duration_ms: number | null
  llm_calls: number
  tokens_by_task: Record<string, number>
  steps: TimelineStep[]
}

function query(f: AuditFilters, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams(extra)
  for (const [k, v] of Object.entries(f)) if (v) q.set(k, v)
  return q.toString()
}

export function csvUrl(f: AuditFilters): string {
  return `${API_URL}/api/audit/export.csv?${query(f)}`
}

/** "plan_approved" -> "Plan approved" */
export function humanize(s: string): string {
  const t = s.replace(/_/g, ' ')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export type KeyValue = { key: string; value: string; depth: number }

/** Details JSON as readable key-value lines; nested objects indent, short lists of plain values join. */
export function flattenDetails(value: unknown, depth = 0, out: KeyValue[] = []): KeyValue[] {
  if (value === null || typeof value !== 'object') return out
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i + 1), v] as const) : Object.entries(value)
  for (const [k, v] of entries) {
    const key = Array.isArray(value) ? `#${k}` : humanize(k)
    if (v === null || v === undefined) out.push({ key, value: '-', depth })
    else if (Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object')) {
      out.push({ key, value: v.length ? v.map((x) => String(x)).join(', ') : 'none', depth })
    } else if (typeof v === 'object') {
      out.push({ key, value: '', depth })
      flattenDetails(v, depth + 1, out)
    } else out.push({ key, value: typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v), depth })
  }
  return out
}

/** Where an entry points to in the app, if anywhere. */
export function entityLink(r: Pick<AuditRow, 'entity_type' | 'entity_id' | 'details'>): { to: string; label: string } | null {
  const id = r.entity_id
  const alertId = typeof r.details.alert_id === 'number' ? r.details.alert_id : null
  switch (r.entity_type) {
    case 'alert':
      return id ? { to: `/alerts/${id}`, label: 'Open alert' } : null
    case 'plan':
      return alertId ? { to: `/alerts/${alertId}`, label: 'Open alert' } : null
    case 'planner_run':
      return id ? { to: `/audit-log?run=${id}`, label: 'Run timeline' } : null
    case 'disruption_event':
      return { to: '/disruptions', label: 'Disruptions' }
    case 'session':
      return { to: '/calendar', label: 'Calendar' }
    case 'reminder_batch':
      return { to: '/reminders', label: 'Reminders' }
    case 'calendar_outbox':
      return { to: '/simulation', label: 'Calendar sync' }
    default:
      return null
  }
}

export function useAudit(f: AuditFilters, limit: number, offset: number) {
  return useQuery({
    queryKey: ['audit', 'list', f, limit, offset],
    queryFn: ({ signal }) => apiGet<AuditPage>(`/api/audit?${query(f, { limit: String(limit), offset: String(offset) })}`, signal),
  })
}

export function useAuditFacets() {
  return useQuery({
    queryKey: ['audit', 'facets'],
    queryFn: ({ signal }) => apiGet<{ actors: string[]; actions: string[]; entity_types: string[] }>('/api/audit/facets', signal),
  })
}

export function useRunTimeline(runId: number | null) {
  return useQuery({
    queryKey: ['planner', 'timeline', runId ?? 0],
    queryFn: ({ signal }) => apiGet<RunTimeline>(`/api/planner/runs/${runId}/timeline`, signal),
    enabled: runId !== null,
  })
}
