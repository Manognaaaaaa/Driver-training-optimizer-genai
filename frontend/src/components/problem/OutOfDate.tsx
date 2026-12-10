import { useQuery } from '@tanstack/react-query'
import { apiGet } from '../../lib/api'
import type { AuditPage } from '../../lib/audit'
import { formatDate } from '../../lib/format'
import { useAlertPlans } from '../../lib/inbox'
import { chanceNow } from '../../lib/problems'
import type { Alert } from '../../lib/tracking'
import { Button, Callout } from '../ui'

const pct = (p: number) => Math.round(p * 100)

/** The chance the options were made against: every option of one search shares the same "before". */
export function chanceWhenMade(plans: { scores: { p_hit_before: number } }[]): number | null {
  return plans.length ? plans[0].scores.p_hit_before : null
}

/** "These options were made on Thu 14 May, when the chance was 8%. It is now 14%." Null when the chance has not moved. */
export function outOfDateText(made: number | null, now: number | null, madeOn: string | null): string | null {
  if (made === null || now === null || pct(made) === pct(now)) return null
  return `These options were made ${madeOn ? `on ${formatDate(madeOn)}` : 'earlier'}, when the chance was ${pct(made)}%. It is now ${pct(now)}%.`
}

/** The demo date the options were ranked, from the activity history. */
function useMadeOn(runId: number | null) {
  return useQuery({
    queryKey: ['audit', 'ranked', runId],
    queryFn: ({ signal }) => apiGet<AuditPage>(`/api/audit?action=plans_ranked&entity_type=planner_run&entity_id=${runId}&limit=1`, signal),
    enabled: runId !== null,
    select: (p) => p.items[0]?.sim_time ?? null,
  })
}

/** Shown when the course moved since the options were made, so the "before" on each option no longer matches today. */
export function OutOfDate({ alert, onMakeNew }: { alert: Alert; onMakeNew: () => void }) {
  const plans = useAlertPlans(alert.id, alert.status === 'plans_ready')
  const madeOn = useMadeOn(plans.data?.run_id ?? null)
  if (alert.status !== 'plans_ready' || !plans.data) return null
  const text = outOfDateText(chanceWhenMade(plans.data.plans), chanceNow(alert), madeOn.data ?? null)
  if (!text) return null
  return (
    <Callout tone="warning" title="The numbers moved since these options were made" action={<Button size="sm" variant="secondary" onClick={onMakeNew}>Make new options</Button>}>
      {text}
    </Callout>
  )
}
