// The alerts inbox (Phase 9): ranked plans, the AI message, approve and reject.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPost } from './api'
import type { PlanAction, PlanScores } from './planner'
import { formatPercent } from './format'

export interface AlertMessage {
  title: string
  summary: string
  bullets: string[]
  plans: { plan_rank: number; headline: string; tradeoff: string }[]
  source: 'llm' | 'template'
  grounding: { ok: boolean; attempts: number; problems: string[][]; error?: string | null }
  llm_call_id: number | null
  prompt_version: string
  run_id: number | null
}

export type PlanStatus = 'proposed' | 'approved' | 'rejected' | 'superseded'

export interface RankedPlan {
  id: number
  rank: number
  tag: string
  extra_tags: string[]
  source: 'solver' | 'greedy'
  status: PlanStatus
  scores: PlanScores
  headline: string | null
  tradeoff: string | null
  violations: { code: string; message: string }[]
  actions: PlanAction[]
}

export interface Approved {
  plan_id: number
  tag: string | null
  at: string
  projected_before: number
  projected_after: number
  p_hit_before: number
  p_hit_after: number
  sessions_created: number
  bookings: number
  moves: number
  new_session_ids?: number[]       // approvals before this field existed have none
  changed_session_ids?: number[]
}

export interface AlertPlans {
  alert_id: number
  alert_status: string
  run_id: number | null
  latest_run_id: number | null
  message: AlertMessage | null
  approved: Approved | null
  plans: RankedPlan[]
}

export interface ApproveResult {
  alert_status: string
  sessions_created: number
  bookings: number
  moves: number
  projected_before: number
  projected_after: number
  p_hit_before: number
  p_hit_after: number
  new_session_ids: number[]
  changed_session_ids: number[]
}

/** Link to the calendar showing only the given sessions, or null if there are none. */
export function calendarLink(a: Pick<Approved, 'new_session_ids' | 'changed_session_ids'>): string | null {
  const ids = [...new Set([...(a.new_session_ids ?? []), ...(a.changed_session_ids ?? [])])].sort((x, y) => x - y)
  return ids.length ? `/schedule?sessions=${ids.join(',')}` : null
}

/** Why a chance that does not move can still be a good plan. Null when the numbers speak for themselves. */
export function chanceNote(s: Pick<PlanScores, 'p_hit_before' | 'p_hit_after' | 'expected_gain'>): string | null {
  const same = Math.round(s.p_hit_before * 100) === Math.round(s.p_hit_after * 100)
  if (s.p_hit_after < 0.05 && s.expected_gain > 0) {
    return 'The full target is still out of reach this year, but this option closes part of the gap.'
  }
  if (same && s.p_hit_after >= 0.95) return 'The target was already very likely; this option adds a safety margin.'
  return null
}

/** "1 driver", "3 drivers" */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** "Highest chance" or "Highest chance · Fairest" */
export function tagLine(plan: Pick<RankedPlan, 'tag' | 'extra_tags'>): string {
  return [plan.tag, ...plan.extra_tags].filter(Boolean).join(' · ')
}

/** Number of booking changes (moves plus new bookings). */
export function changes(s: Pick<PlanScores, 'n_moves' | 'n_enrolls'>): number {
  return s.n_moves + s.n_enrolls
}

/** "24% → 71%" */
export function chanceChange(before: number, after: number): string {
  return `${formatPercent(before)} → ${formatPercent(after)}`
}

/** "+14.2" for an expected gain of completions. */
export function gainText(gain: number): string {
  const v = Math.round(gain * 10) / 10
  return `${v > 0 ? '+' : ''}${v}`
}

/** "today", "1 day", "5 days", "3 weeks" */
export function ageText(days: number): string {
  if (days <= 0) return 'today'
  if (days < 14) return `${days} day${days === 1 ? '' : 's'}`
  const weeks = Math.floor(days / 7)
  return `${weeks} weeks`
}

/** Plain words for a fairness gap. */
export function fairnessText(gap: number): string {
  return gap === 0 ? 'No group affected' : `At most ${gap} change${gap === 1 ? '' : 's'} in one shift or depot`
}

/** The sentence for an action; the API sends one, older runs fall back to the labels. */
export function actionText(a: PlanAction): string {
  if (a.text) return a.text
  const who = a.driver ? `${a.driver.name} (${a.driver.employee_code})` : 'a driver'
  if (a.type === 'add_session') return `Add ${a.label ?? 'a new session'}${a.trainer ? `, with ${a.trainer}` : ''}`
  if (a.type === 'enroll_driver') return `Book ${who} into ${a.to ?? 'a session'}`
  return `Move ${who} from ${a.from ?? 'a session'} to ${a.to ?? 'a session'}`
}

export const inboxKeys = {
  plans: (alertId: number) => ['alerts', 'plans', alertId] as const,
}

export function useAlertPlans(alertId: number, enabled = true) {
  return useQuery({
    queryKey: inboxKeys.plans(alertId),
    queryFn: ({ signal }) => apiGet<AlertPlans>(`/api/alerts/${alertId}/plans`, signal),
    enabled: enabled && Number.isFinite(alertId),
  })
}

/** Approve, reject and reject all. Every success refreshes everything: the schedule, forecast and alerts change. */
export function useDecisions(alertId: number) {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries()
  return {
    approve: useMutation({
      mutationFn: (planId: number) => apiPost<ApproveResult>(`/api/alerts/${alertId}/plans/${planId}/approve`),
      onSettled: refresh,
    }),
    reject: useMutation({
      mutationFn: ({ planId, reason }: { planId: number; reason: string }) =>
        apiPost<unknown>(`/api/alerts/${alertId}/plans/${planId}/reject`, { reason }),
      onSuccess: refresh,
    }),
    rejectAll: useMutation({
      mutationFn: (reason: string) => apiPost<unknown>(`/api/alerts/${alertId}/reject_all`, { reason }),
      onSuccess: refresh,
    }),
  }
}

const pctText = formatPercent

/** What changed once an option was used, as plain lines. Lines with nothing to say are left out. */
export function approvedLines(a: Approved): string[] {
  const lines: string[] = []
  if (a.sessions_created) lines.push(`${plural(a.sessions_created, 'session')} added`)
  if (a.bookings) lines.push(`${plural(a.bookings, 'driver')} booked`)
  if (a.moves) lines.push(`${plural(a.moves, 'driver')} moved to better times`)
  lines.push(`Chance to hit the target: ${pctText(a.p_hit_before)} before, ${pctText(a.p_hit_after)} after`)
  lines.push(`Expected by 31 Dec: ${Math.round(a.projected_before)} before, ${Math.round(a.projected_after)} after`)
  return lines
}
