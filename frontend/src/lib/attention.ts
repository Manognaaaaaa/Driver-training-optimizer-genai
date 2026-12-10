// What needs a trainer now: problems with options waiting for a choice, problem reports waiting for a check,
// problems where no option worked, and open problems with no options yet. Used by Home and the sidebar counts.
import type { StatusKey } from '../components/ui/status'
import { useDisruptions, type Disruption } from './disruptions'
import { useAlerts, type Alert } from './tracking'

export interface AttentionItem {
  key: string
  kind: 'decide' | 'check' | 'stuck' | 'plan'
  status: StatusKey
  /** For the course colour dot; problem reports have none. */
  courseId?: number
  /** The one sentence a manager reads. */
  title: string
  /** A short second line, or empty. */
  detail: string
  action: string
  to: string
  tone: 'danger' | 'warning' | 'accent'
}

const LIMIT = 20

function standing(a: Alert): string {
  if (a.risk_level === 'high') return `${a.course_name} is behind.`
  if (a.risk_level === 'medium') return `${a.course_name} needs watching.`
  return `${a.course_name} may miss its target.`
}

function expected(a: Alert): string {
  return a.details.projected !== undefined && a.details.target !== undefined
    ? `Expected by 31 Dec: ${Math.round(a.details.projected)} of ${a.details.target}.`
    : ''
}

const tone = (a: Alert): AttentionItem['tone'] => (a.risk_level === 'high' ? 'danger' : 'warning')

/**
 * Most urgent first: options waiting for a choice, then problem reports to check, then problems where no option
 * worked, then problems with no options yet. `optionCounts` (problem id to number of options) is optional.
 */
export function attentionItems(
  ready: Alert[],
  open: Alert[],
  waiting: Disruption[],
  stuck: Alert[] = [],
  optionCounts: ReadonlyMap<number, number> = new Map(),
): AttentionItem[] {
  return [
    ...ready.map((a): AttentionItem => {
      const n = optionCounts.get(a.id)
      const label = n ? `${n} option${n === 1 ? '' : 's'} ready.` : 'Options ready.'
      return {
        key: `alert-${a.id}`, kind: 'decide', status: 'plans_ready', courseId: a.course_id,
        title: `${standing(a)} ${label} Choose one.`, detail: expected(a),
        action: 'Choose an option', to: `/action-needed/${a.id}`, tone: tone(a),
      }
    }),
    ...waiting.map((d): AttentionItem => ({
      key: `disruption-${d.id}`, kind: 'check', status: 'needs_check',
      title: d.raw_text ? `A problem report is waiting: "${d.raw_text}"` : 'A problem report is waiting for your check.',
      detail: 'Nothing changes until you check what the app understood.',
      action: 'Check report', to: `/report?open=${d.id}`, tone: 'accent',
    })),
    ...stuck.map((a): AttentionItem => ({
      key: `alert-${a.id}`, kind: 'stuck', status: 'no_plans', courseId: a.course_id,
      title: `${standing(a)} No option worked under the booking rules.`, detail: expected(a),
      action: 'Try again', to: `/action-needed/${a.id}`, tone: tone(a),
    })),
    ...open.map((a): AttentionItem => ({
      key: `alert-${a.id}`, kind: 'plan', status: 'needs_plans', courseId: a.course_id,
      title: `${standing(a)} No options yet.`, detail: expected(a),
      action: 'Find options', to: `/action-needed/${a.id}`, tone: tone(a),
    })),
  ]
}

export function useAttention() {
  const ready = useAlerts({ status: 'plans_ready', limit: LIMIT })
  const open = useAlerts({ status: 'open', limit: LIMIT })
  const stuck = useAlerts({ status: 'no_valid_plans', limit: LIMIT })
  const parsed = useDisruptions({ status: 'parsed', limit: LIMIT })
  const confirm = useDisruptions({ status: 'needs_confirmation', limit: LIMIT })
  const waiting = [...(parsed.data?.items ?? []), ...(confirm.data?.items ?? [])]
  const all = [ready, open, stuck, parsed, confirm]
  const lists = { ready: ready.data?.items ?? [], open: open.data?.items ?? [], waiting, stuck: stuck.data?.items ?? [] }
  return {
    lists,
    items: attentionItems(lists.ready, lists.open, lists.waiting, lists.stuck),
    isPending: all.some((q) => q.isPending),
    isError: all.some((q) => q.isError),
    refetch: () => all.forEach((q) => void q.refetch()),
    updatedAt: Math.max(...all.map((q) => q.dataUpdatedAt)),
    counts: {
      alerts: (ready.data?.total ?? 0) + (open.data?.total ?? 0),
      disruptions: (parsed.data?.total ?? 0) + (confirm.data?.total ?? 0),
      decide: ready.data?.total ?? 0,
      stuck: stuck.data?.total ?? 0,
    },
  }
}
