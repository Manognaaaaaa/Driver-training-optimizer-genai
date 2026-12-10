import {
  Ban,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  Eye,
  Hand,
  Hourglass,
  Info,
  ListChecks,
  LoaderCircle,
  ThumbsUp,
  Trophy,
  TrendingDown,
  type LucideIcon,
} from 'lucide-react'
import { PROBLEM_STATUS, RISK } from '../../lib/wording'

/**
 * Every status the app shows, with one fixed label, colour and icon, so a status looks the same on every page.
 *
 * Colours (tones):
 * - ok (green): on track, done well
 * - watch (amber): worth a look
 * - behind (red): behind or wrong
 * - action (teal brand): your turn, something waits for your decision
 * - info (blue): information, work in progress
 * - done (grey): finished, closed or inactive
 */
export type StatusTone = 'ok' | 'watch' | 'behind' | 'action' | 'info' | 'done'

export type StatusKey =
  | 'on_track' | 'watch' | 'behind' | 'target_met' | 'too_early'
  | 'needs_check' | 'needs_plans' | 'plans_ready' | 'planning' | 'no_plans'
  | 'approved' | 'applied' | 'rejected' | 'resolved' | 'cancelled' | 'failed'
  | 'done' | 'info' | 'inactive'

export interface StatusDef {
  label: string
  tone: StatusTone
  icon: LucideIcon
}

export const STATUSES: Record<StatusKey, StatusDef> = {
  on_track: { label: RISK.low, tone: 'ok', icon: CircleCheck },
  watch: { label: RISK.medium, tone: 'watch', icon: Eye },
  behind: { label: RISK.high, tone: 'behind', icon: TrendingDown },
  target_met: { label: RISK.achieved, tone: 'ok', icon: Trophy },
  too_early: { label: RISK.insufficient_data, tone: 'done', icon: Hourglass },
  needs_check: { label: 'Needs your check', tone: 'action', icon: Hand },
  needs_plans: { label: PROBLEM_STATUS.open, tone: 'watch', icon: CircleAlert },
  plans_ready: { label: PROBLEM_STATUS.plans_ready, tone: 'action', icon: ListChecks },
  planning: { label: PROBLEM_STATUS.planning, tone: 'info', icon: LoaderCircle },
  no_plans: { label: PROBLEM_STATUS.no_valid_plans, tone: 'behind', icon: CircleX },
  approved: { label: 'Option in use', tone: 'ok', icon: ThumbsUp },
  applied: { label: 'Applied', tone: 'ok', icon: CircleCheck },
  rejected: { label: 'Turned down', tone: 'done', icon: Ban },
  resolved: { label: PROBLEM_STATUS.resolved, tone: 'done', icon: CircleCheck },
  cancelled: { label: 'Cancelled', tone: 'done', icon: CircleMinus },
  failed: { label: 'Failed', tone: 'behind', icon: CircleX },
  done: { label: 'Done', tone: 'done', icon: CircleCheck },
  info: { label: 'Info', tone: 'info', icon: Info },
  inactive: { label: 'Inactive', tone: 'done', icon: CircleDashed },
}

export const STATUS_KEYS = Object.keys(STATUSES) as StatusKey[]

/** Classes per tone: soft background, text and ring for pills; a solid colour for dots and bars. */
export const TONE_CLASSES: Record<StatusTone, { pill: string; solid: string; text: string; soft: string }> = {
  ok: { pill: 'bg-ok-soft text-emerald-800 ring-emerald-200', solid: 'bg-ok', text: 'text-ok', soft: 'bg-ok-soft' },
  watch: { pill: 'bg-watch-soft text-amber-800 ring-amber-200', solid: 'bg-amber-500', text: 'text-watch', soft: 'bg-watch-soft' },
  behind: { pill: 'bg-behind-soft text-red-700 ring-red-200', solid: 'bg-behind', text: 'text-behind', soft: 'bg-behind-soft' },
  action: { pill: 'bg-brand-50 text-brand-800 ring-brand-200', solid: 'bg-brand-600', text: 'text-brand-700', soft: 'bg-brand-50' },
  info: { pill: 'bg-info-soft text-blue-800 ring-blue-200', solid: 'bg-info', text: 'text-info', soft: 'bg-info-soft' },
  done: { pill: 'bg-done-soft text-gray-700 ring-gray-200', solid: 'bg-gray-400', text: 'text-done', soft: 'bg-done-soft' },
}

/** The forecast's risk level (from the API) as a status. */
export function statusForRisk(level: 'high' | 'medium' | 'low' | 'achieved' | 'insufficient_data'): StatusKey {
  return ({ high: 'behind', medium: 'watch', low: 'on_track', achieved: 'target_met', insufficient_data: 'too_early' } as const)[level]
}

/** An alert's status (from the API) as a status. */
export function statusForAlert(status: 'open' | 'planning' | 'plans_ready' | 'approved' | 'rejected' | 'resolved' | 'no_valid_plans'): StatusKey {
  return ({
    open: 'needs_plans',
    planning: 'planning',
    plans_ready: 'plans_ready',
    approved: 'approved',
    rejected: 'rejected',
    resolved: 'resolved',
    no_valid_plans: 'no_plans',
  } as const)[status]
}
