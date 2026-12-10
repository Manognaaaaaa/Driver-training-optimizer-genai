// What needs a trainer now: alerts with plans waiting for a decision, open alerts with no plans yet,
// and typed disruptions waiting for a check. Used by the Dashboard and the sidebar counts.
import { useDisruptions, type Disruption } from './disruptions'
import { useAlerts, type Alert } from './tracking'
import { RISK_LABELS } from './risk'

export interface AttentionItem {
  key: string
  kind: 'decide' | 'plan' | 'check'
  title: string
  detail: string
  action: string
  to: string
  tone: 'danger' | 'warning' | 'accent'
}

const LIMIT = 20

/** Most urgent first: decisions waiting, then disruptions to check, then alerts with no plans yet. */
export function attentionItems(ready: Alert[], open: Alert[], waiting: Disruption[]): AttentionItem[] {
  const forecast = (a: Alert) =>
    a.details.projected !== undefined && a.details.target !== undefined
      ? `expected ${Math.round(a.details.projected)} of ${a.details.target} by 31 Dec`
      : RISK_LABELS[a.risk_level].toLowerCase()
  return [
    ...ready.map((a): AttentionItem => ({
      key: `alert-${a.id}`, kind: 'decide', title: `${a.course_name}: options ready`,
      detail: `${RISK_LABELS[a.risk_level]}, ${forecast(a)}. Compare the options and choose one.`,
      action: 'See options', to: `/action-needed/${a.id}`, tone: a.risk_level === 'high' ? 'danger' : 'warning',
    })),
    ...waiting.map((d): AttentionItem => ({
      key: `disruption-${d.id}`, kind: 'check', title: 'A problem report needs a check',
      detail: d.raw_text ? `"${d.raw_text}"` : 'Check what the app understood before anything changes.',
      action: 'Check it', to: `/report?open=${d.id}`, tone: 'accent',
    })),
    ...open.map((a): AttentionItem => ({
      key: `alert-${a.id}`, kind: 'plan', title: `${a.course_name}: may miss its target`,
      detail: `${RISK_LABELS[a.risk_level]}, ${forecast(a)}. No options yet.`,
      action: 'Find options', to: `/action-needed/${a.id}`, tone: a.risk_level === 'high' ? 'danger' : 'warning',
    })),
  ]
}

export function useAttention() {
  const ready = useAlerts({ status: 'plans_ready', limit: LIMIT })
  const open = useAlerts({ status: 'open', limit: LIMIT })
  const parsed = useDisruptions({ status: 'parsed', limit: LIMIT })
  const confirm = useDisruptions({ status: 'needs_confirmation', limit: LIMIT })
  const waiting = [...(parsed.data?.items ?? []), ...(confirm.data?.items ?? [])]
  const items = attentionItems(ready.data?.items ?? [], open.data?.items ?? [], waiting)
  return {
    items,
    isPending: ready.isPending || open.isPending || parsed.isPending || confirm.isPending,
    isError: ready.isError || open.isError || parsed.isError || confirm.isError,
    refetch: () => { void ready.refetch(); void open.refetch(); void parsed.refetch(); void confirm.refetch() },
    updatedAt: Math.max(ready.dataUpdatedAt, open.dataUpdatedAt, parsed.dataUpdatedAt, confirm.dataUpdatedAt),
    counts: {
      alerts: (ready.data?.total ?? 0) + (open.data?.total ?? 0),
      disruptions: (parsed.data?.total ?? 0) + (confirm.data?.total ?? 0),
    },
  }
}
