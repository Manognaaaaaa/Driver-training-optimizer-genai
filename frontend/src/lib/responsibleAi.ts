import { useQuery } from '@tanstack/react-query'
import type { BadgeTone } from '../components/ui/Badge'
import { apiGet } from './api'
import { formatNumber, formatPercent } from './format'

export type MetricStatus = 'green' | 'amber' | 'red' | 'no_data'

export interface Metric {
  key: string
  label: string
  value: number | null
  n: number | null
  unit: 'rate' | 'count' | 'tokens'
  target: number
  direction: 'min' | 'max'
  status: MetricStatus
  note: string | null
  link: string | null
}

export interface MetricGroup {
  key: string
  title: string
  metrics: Metric[]
}

export interface RaiMetrics {
  groups: MetricGroup[]
  status_counts: Record<MetricStatus, number>
  leakage: { stored: { call_id: number; task: string; issues: string[] }[]; templates: Record<string, string[]> }
  llm: { by_provider: Record<string, number>; by_task: Record<string, number>; by_status: Record<string, number>; calls: number }
}

export const STATUS_TONE: Record<MetricStatus, BadgeTone> = { green: 'success', amber: 'warning', red: 'danger', no_data: 'neutral' }
export const STATUS_LABEL: Record<MetricStatus, string> = { green: 'On target', amber: 'Close', red: 'Off target', no_data: 'No data yet' }

function fmt(unit: Metric['unit'], v: number): string {
  if (unit === 'rate') return formatPercent(v)
  return formatNumber(Math.round(v))
}

export function formatValue(m: Metric): string {
  return m.value === null ? '-' : fmt(m.unit, m.value)
}

/** "Target: at least 95%" / "Target: 0" / "Target: at most 10%" */
export function formatTarget(m: Metric): string {
  const t = fmt(m.unit, m.target)
  if (m.target === 0 && m.direction === 'max') return 'Target: 0'
  return `Target: ${m.direction === 'min' ? 'at least' : 'at most'} ${t}`
}

export function useRaiMetrics() {
  return useQuery({
    queryKey: ['responsible-ai', 'metrics'],
    queryFn: ({ signal }) => apiGet<RaiMetrics>('/api/responsible-ai/metrics', signal),
  })
}
