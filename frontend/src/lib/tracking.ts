import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPost } from './api'
import { toQuery, type Page, type Params, type TrainingSession } from './resources'

export type RiskLevel = 'achieved' | 'low' | 'medium' | 'high' | 'insufficient_data'
export type ShortfallType = 'capacity_gap' | 'attendance_gap' | 'pool_gap'
export type AlertStatus = 'open' | 'planning' | 'plans_ready' | 'approved' | 'rejected' | 'resolved' | 'no_valid_plans'

export interface Reason {
  code: string
  [key: string]: number | string
}

export interface SeriesPoint {
  week_end: string
  actual: number | null
  pace: number
}

export interface CourseRow {
  course_id: number
  code: string
  name: string
  target: number
  attended: number
  completion: number
  pace: number
  gap: number
  projected: number
  low: number
  high: number
  p_hit: number
  risk_level: RiskLevel
  shortfall_type: ShortfallType | null
  show_up: number
  fill: number
  fleet_show_up: number
  completed_sessions: number
  future_sessions: number
  booked_future: number
  free_future: number
  pool_size: number
  pool_left: number
  reasons: Reason[]
  alert_id: number | null
  alert_status: AlertStatus | null
}

export interface Summary {
  now: string
  target: number
  attended: number
  completion: number
  expected: number
  courses: number
  at_risk: number
  by_risk: Record<RiskLevel, number>
  open_alerts: number
  series: SeriesPoint[]
}

export interface Snapshot {
  sim_date: string
  attended: number
  projected: number
  low: number
  high: number
  p_hit: number
  risk_level: RiskLevel
}

export interface AlertFollows {
  alert_id: number
  approved_at: string
  plan_id: number | null
  p_hit_at_approval: number
  p_hit_now: number
}

export interface Alert {
  id: number
  course_id: number
  course_code: string
  course_name: string
  status: AlertStatus
  risk_level: RiskLevel
  shortfall_type: ShortfallType
  stale: boolean
  details: {
    projected?: number
    low?: number
    high?: number
    p_hit?: number
    attended?: number
    target?: number
    reasons?: Reason[]
    latest?: { risk_level: RiskLevel; projected: number; p_hit: number; at: string }
    /** Set on an alert opened because an approved one was still behind (re-planning). */
    follows?: AlertFollows
    /** Set on an approved alert closed because its plan was not enough. */
    closed_as?: 'approved_insufficient'
    followed_by?: number
    [key: string]: unknown
  }
  opened_at: string
  updated_at: string
  resolved_at: string | null
  age_days: number
  has_message: boolean
}

export interface CourseDetail extends CourseRow {
  now: string
  series: SeriesPoint[]
  snapshots: Snapshot[]
  upcoming: TrainingSession[]
  alert: Alert | null
}

export const trackingKeys = {
  all: ['tracking'] as const,
  summary: () => ['tracking', 'summary'] as const,
  courses: () => ['tracking', 'courses'] as const,
  course: (id: number) => ['tracking', 'course', id] as const,
  alerts: (params: Params) => ['alerts', 'list', params] as const,
  alert: (id: number) => ['alerts', 'detail', id] as const,
}

export function useSummary() {
  return useQuery({ queryKey: trackingKeys.summary(), queryFn: ({ signal }) => apiGet<Summary>('/api/tracking/summary', signal) })
}

export function useCourseRows() {
  return useQuery({ queryKey: trackingKeys.courses(), queryFn: ({ signal }) => apiGet<CourseRow[]>('/api/tracking/courses', signal) })
}

export function useCourseDetail(id: number) {
  return useQuery({
    queryKey: trackingKeys.course(id),
    queryFn: ({ signal }) => apiGet<CourseDetail>(`/api/tracking/courses/${id}`, signal),
    enabled: Number.isFinite(id),
  })
}

export function useAlerts(params: Params) {
  return useQuery({
    queryKey: trackingKeys.alerts(params),
    queryFn: ({ signal }) => apiGet<Page<Alert>>(`/api/alerts${toQuery(params)}`, signal),
    placeholderData: (prev) => prev,
  })
}

export function useAlert(id: number | null) {
  return useQuery({
    queryKey: trackingKeys.alert(id ?? 0),
    queryFn: ({ signal }) => apiGet<Alert>(`/api/alerts/${id}`, signal),
    enabled: id !== null,
  })
}

export function useRecompute() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiPost<CourseRow[]>('/api/tracking/recompute'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: trackingKeys.all })
      qc.invalidateQueries({ queryKey: ['alerts'] })
    },
  })
}
