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
      return id ? { to: `/action-needed/${id}`, label: 'Open problem' } : null
    case 'plan':
      return alertId ? { to: `/action-needed/${alertId}`, label: 'Open problem' } : null
    case 'planner_run':
      return id ? { to: `/activity?run=${id}`, label: 'How the AI made these' } : null
    case 'disruption_event':
      return { to: '/report', label: 'Problem reports' }
    case 'session':
      return { to: '/schedule', label: 'Schedule' }
    case 'reminder_batch':
      return { to: '/reminders', label: 'Reminders' }
    case 'calendar_outbox':
      return { to: '/demo', label: 'Calendar sync' }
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

export type AuditItem = { kind: 'row'; row: AuditRow } | { kind: 'group'; key: number; rows: AuditRow[] }

/** Runs of 3 or more consecutive rows with the same who, what, on and time (one approval books 40 drivers)
 * become one group, so the log reads as what happened rather than a wall of identical lines. */
export function groupRuns(rows: AuditRow[], min = 3): AuditItem[] {
  const out: AuditItem[] = []
  const same = (a: AuditRow, b: AuditRow) =>
    a.actor === b.actor && a.action === b.action && a.entity_type === b.entity_type && a.sim_time === b.sim_time
  let i = 0
  while (i < rows.length) {
    let j = i + 1
    while (j < rows.length && same(rows[i], rows[j])) j++
    if (j - i >= min) out.push({ kind: 'group', key: rows[i].id, rows: rows.slice(i, j) })
    else for (let k = i; k < j; k++) out.push({ kind: 'row', row: rows[k] })
    i = j
  }
  return out
}
