import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BadgeTone } from '../components/ui'
import { useLiveStatus } from './live'
import { apiGet, apiPost } from './api'
import { trackingKeys } from './tracking'

export type Lever =
  | 'fill_free_seats'
  | 'move_to_fitting_shift_slot'
  | 'add_sessions'
  | 'larger_sessions'
  | 'prefer_high_show_up'
  | 'use_evening_slots'

export type WeightKey = 'gap_closed' | 'p_hit' | 'changes' | 'trainer_load' | 'fairness'
export type RunStatus = 'queued' | 'running' | 'done' | 'failed'
export type SpecStatus = 'active' | 'kept' | 'replaced' | 'dropped' | 'invalid' | 'duplicate'

export interface SpecBody {
  name?: string
  levers?: string[]
  priority?: string[]
  target_shift?: string
  weights?: Partial<Record<WeightKey, number>>
  caps?: { max_new_sessions?: number; max_moves_per_driver?: number; max_group_share?: number }
  rationale?: string
}

export interface PlanScores {
  expected_gain: number
  p_hit_before: number
  p_hit_after: number
  n_moves: number
  n_enrolls: number
  n_new_sessions: number
  trainer_hours: number
  fairness_gap: number
  changes_by_shift: Record<string, number>
  changes_by_depot: Record<string, number>
}

export interface PlanAction {
  type: 'add_session' | 'enroll_driver' | 'move_driver'
  label?: string
  trainer?: string
  room?: string
  capacity?: number
  driver?: { employee_code: string; name: string; shift: string }
  from?: string
  to?: string
  course?: string
  text?: string
}

export interface RunPlan {
  id: number
  source: 'solver' | 'greedy'
  status: 'proposed' | 'superseded' | 'approved' | 'rejected'
  is_valid: boolean
  scores: PlanScores
  solver_status: string | null
  reason: string | null
  seconds: number | null
  n_actions: number
  violations: string[]
  actions: PlanAction[] | null
}

export interface RunSpec {
  id: number
  index: number
  source: 'llm' | 'fallback'
  status: SpecStatus
  is_valid: boolean
  is_duplicate: boolean
  note: string | null
  spec: SpecBody
  plan: RunPlan | null
}

export interface TraceRound {
  round: number
  provider?: string
  model?: string
  tokens?: number
  latency_ms?: number
  cache_hit?: boolean
  error?: string
  fallback?: boolean
  source?: string
  replacements?: { name: string; replaces: string; reason: string }[]
}

export interface PlannerRun {
  id: number
  alert_id: number
  course_name: string | null
  status: RunStatus
  error: string | null
  created_at: string
  n_rounds: number
  n_specs: number
  n_plans_valid: number
  total_tokens: number
  duration_ms: number | null
  llm_calls: number
  progress: { stage?: string; round?: number; solved?: number; total?: number }
  trace: TraceRound[]
  outcome: { status: string; reason?: string; valid_plans?: number; ranked?: number } | null
  ranking?: { candidates: number; non_dominated: number; dropped_zero_gain: number; dropped_duplicates: number } | null
  explainer?: { source: 'llm' | 'template'; attempts: number; tokens: number; error?: string | null } | null
  rounds: { round: number; specs: RunSpec[] }[]
  greedy: RunPlan | null
}

export interface RunSummary {
  id: number
  alert_id: number
  status: RunStatus
  n_plans_valid: number
  total_tokens: number
  duration_ms: number | null
  created_at: string
}

export const LEVER_LABELS: Record<Lever, string> = {
  fill_free_seats: 'Fill free seats',
  move_to_fitting_shift_slot: 'Move to a slot that fits the shift',
  add_sessions: 'Add sessions',
  larger_sessions: 'Larger sessions',
  prefer_high_show_up: 'Prefer likely attendees',
  use_evening_slots: 'Evening slots',
}

export const WEIGHT_LABELS: Record<WeightKey, string> = {
  gap_closed: 'Close the gap',
  p_hit: 'Chance to hit target',
  changes: 'Few changes',
  trainer_load: 'Light trainer load',
  fairness: 'Fair spread',
}

export const WEIGHT_KEYS: WeightKey[] = ['gap_closed', 'p_hit', 'changes', 'trainer_load', 'fairness']

export const SPEC_STATUS: Record<SpecStatus, { label: string; tone: BadgeTone }> = {
  active: { label: 'Solved', tone: 'accent' },
  kept: { label: 'Kept', tone: 'success' },
  replaced: { label: 'Replaced', tone: 'neutral' },
  dropped: { label: 'Dropped', tone: 'neutral' },
  invalid: { label: 'Not valid', tone: 'danger' },
  duplicate: { label: 'Duplicate', tone: 'warning' },
}

export const STAGE_LABELS: Record<string, string> = {
  queued: 'Waiting to start',
  preparing: 'Reading the situation',
  asking: 'Asking the AI for ideas',
  solving: 'Building and checking options',
  reviewing: 'An AI reviewer is checking the best options',
  refining: 'Asking the AI to improve its ideas',
  ranking: 'Picking the best options',
  explaining: 'Writing the summary',
  done: 'Finished',
}

export function leverLabel(lever: string): string {
  return LEVER_LABELS[lever as Lever] ?? lever.replace(/_/g, ' ')
}

/** Weights as shares of 100%, in a fixed order. All zero (or missing) gives all zero. */
export function weightShares(weights: SpecBody['weights']): { key: WeightKey; label: string; share: number }[] {
  const values = WEIGHT_KEYS.map((k) => Math.max(0, Number(weights?.[k] ?? 0)))
  const total = values.reduce((a, b) => a + b, 0)
  return WEIGHT_KEYS.map((key, i) => ({ key, label: WEIGHT_LABELS[key], share: total > 0 ? values[i] / total : 0 }))
}

/** The caps in plain words. */
export function capsText(caps: SpecBody['caps']): string[] {
  if (!caps) return []
  const out: string[] = []
  const n = caps.max_new_sessions ?? 0
  out.push(n === 0 ? 'No new sessions' : `Up to ${n} new session${n === 1 ? '' : 's'}`)
  out.push(caps.max_moves_per_driver ? 'Booked drivers may be moved' : 'No moves')
  const share = caps.max_group_share ?? 1
  if (share < 1) out.push(`No shift or depot takes more than ${Math.round(share * 100)}% of changes`)
  return out
}

export function sourceLabel(source: string): string {
  return source === 'llm' ? 'AI' : source === 'fallback' ? 'Built-in' : source === 'greedy' ? 'Simple fill' : source
}

export function isRunning(run: { status: RunStatus } | null | undefined): boolean {
  return run?.status === 'queued' || run?.status === 'running'
}

export function progressText(run: PlannerRun): string {
  const p = run.progress ?? {}
  const stage = STAGE_LABELS[p.stage ?? run.status] ?? 'Working'
  if (p.stage === 'solving' && p.total) return `${stage}: ${p.solved ?? 0} of ${p.total}${p.round === 2 ? ' (second try)' : ''}`
  return p.round === 2 ? `${stage} (second try)` : stage
}

export const plannerKeys = {
  runs: (alertId: number) => ['planner', 'runs', alertId] as const,
  run: (id: number) => ['planner', 'run', id] as const,
}

export function useAlertRuns(alertId: number) {
  return useQuery({
    queryKey: plannerKeys.runs(alertId),
    queryFn: ({ signal }) => apiGet<RunSummary[]>(`/api/planner/runs?alert_id=${alertId}&limit=5`, signal),
    enabled: Number.isFinite(alertId),
  })
}

/** Live planner_progress events refresh the run; polling every 2 seconds is only the fallback when the stream is down. */
export function usePlannerRun(id: number | null) {
  const qc = useQueryClient()
  const live = useLiveStatus() === 'live'      // a change re-renders, so polling restarts if the stream drops
  return useQuery({
    queryKey: plannerKeys.run(id ?? 0),
    queryFn: async ({ signal }) => {
      const run = await apiGet<PlannerRun>(`/api/planner/runs/${id}`, signal)
      if (!isRunning(run)) {
        void qc.invalidateQueries({ queryKey: trackingKeys.alert(run.alert_id) })
        void qc.invalidateQueries({ queryKey: ['alerts'] })
      }
      return run
    },
    enabled: id !== null,
    refetchInterval: (q) => (isRunning(q.state.data) && !live ? 2000 : false),
  })
}

export function useStartRun(alertId: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => apiPost<PlannerRun>('/api/planner/runs', { alert_id: alertId }),
    onSuccess: (run) => {
      qc.setQueryData(plannerKeys.run(run.id), run)
      void qc.invalidateQueries({ queryKey: plannerKeys.runs(alertId) })
      void qc.invalidateQueries({ queryKey: trackingKeys.alert(alertId) })
    },
  })
}

/** The five stages shown while options are being made. */
export const MAKING_STAGES = ['Reading the problem', 'AI is suggesting ideas', 'Scheduler is building options', 'Checking the rules', 'Picking the best 3'] as const

/** Which of the five stages a running search is on (0 to 4), from the run's progress. */
export function makingStage(progress: PlannerRun['progress'] | undefined): number {
  switch (progress?.stage) {
    case 'asking':
    case 'refining': return 1
    case 'solving': return 2
    case 'reviewing': return 3
    case 'ranking':
    case 'explaining':
    case 'done': return 4
    default: return 0
  }
}
