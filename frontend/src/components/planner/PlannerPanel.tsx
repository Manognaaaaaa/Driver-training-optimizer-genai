import { useState } from 'react'
import { isRunning, progressText, useAlertRuns, usePlannerRun, useStartRun, type PlannerRun } from '../../lib/planner'
import { ALERT_STATUS_LABELS } from '../../lib/risk'
import { W } from '../../lib/wording'
import type { Alert } from '../../lib/tracking'
import { Button, Card, CardBody, CardHeader, ErrorState, LoadingState, useToast } from '../ui'
import { HowAiMadeThese } from '../howAiMade/HowAiMadeThese'

const PLANNABLE = ['open', 'rejected', 'no_valid_plans', 'plans_ready']

export function PlannerPanel({ alert }: { alert: Alert }) {
  const runs = useAlertRuns(alert.id)
  const [started, setStarted] = useState<number | null>(null)
  const runId = started ?? runs.data?.[0]?.id ?? null    // the run just started, else the latest one
  const run = usePlannerRun(runId)
  const start = useStartRun(alert.id)
  const toast = useToast()

  const busy = start.isPending || isRunning(run.data) || alert.status === 'planning'
  const canStart = PLANNABLE.includes(alert.status) && !busy

  return (
    <Card>
      <CardHeader
        title={runId ? W.makeOptions : 'Find options'}
        description="The AI suggests a few ways to catch up, the scheduler works out the exact bookings, and every booking gets a rule check. The best 3 options are shown for you to choose from."
        actions={
          <Button variant={alert.status === 'plans_ready' || runId ? 'secondary' : 'primary'} disabled={!canStart} loading={busy}
            onClick={() => start.mutate(undefined, {
              onSuccess: (r) => { setStarted(r.id); toast.success('Finding options. This takes about half a minute.') },
              onError: (e) => toast.error(e.message),
            })}>
            {busy ? 'Finding options...' : runId ? W.makeOptions : 'Find options'}
          </Button>
        }
      />
      <CardBody className="space-y-4">
        {!PLANNABLE.includes(alert.status) && alert.status !== 'planning' && (
          <p className="text-sm text-gray-600">New options are not needed: this problem is {ALERT_STATUS_LABELS[alert.status].toLowerCase()}.</p>
        )}
        {runId === null ? (
          runs.isPending ? <LoadingState message="Loading earlier options..." /> : <p className="text-sm text-gray-600">No options yet. Press "Find options" to get three to choose from.</p>
        ) : run.isPending ? (
          <LoadingState message="Loading the options..." />
        ) : run.isError ? (
          <ErrorState title="Could not load the options" message={run.error.message} onRetry={() => run.refetch()} />
        ) : (
          <RunView run={run.data} />
        )}
      </CardBody>
    </Card>
  )
}

function RunView({ run }: { run: PlannerRun }) {
  if (isRunning(run)) {
    const p = run.progress
    const pct = p.total ? Math.round(((p.solved ?? 0) / p.total) * 100) : 0
    return (
      <div className="space-y-2" aria-live="polite">
        <p className="text-sm text-gray-700">{progressText(run)}</p>
        <div className="h-2 rounded bg-gray-100"><div className="h-2 rounded bg-brand-600 transition-all" style={{ width: `${pct}%` }} /></div>
      </div>
    )
  }
  if (run.status === 'failed') {
    return <ErrorState title="Could not find options" message={run.error ?? 'Something went wrong.'} />
  }
  return (
    <div className="space-y-4">
      {run.outcome?.status === 'no_valid_plans' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">No workable option. {run.outcome.reason}</p>
      )}
      <HowAiMadeThese run={run} />
    </div>
  )
}
