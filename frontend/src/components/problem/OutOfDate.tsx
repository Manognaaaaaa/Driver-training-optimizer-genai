import { useQuery } from '@tanstack/react-query'
import { apiGet } from '../../lib/api'
import type { AuditPage } from '../../lib/audit'
import { useAlertPlans } from '../../lib/inbox'
import { chanceWhenMade, outOfDateText } from '../../lib/options'
import { chanceNow } from '../../lib/problems'
import type { Alert } from '../../lib/tracking'
import { Button, Callout } from '../ui'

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
