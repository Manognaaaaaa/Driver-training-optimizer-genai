import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatMs, formatNumber } from '../../lib/format'
import { isRunning, progressText, useAlertRuns, usePlannerRun, useStartRun, type PlannerRun } from '../../lib/planner'
import { ALERT_STATUS_LABELS } from '../../lib/risk'
import type { Alert } from '../../lib/tracking'
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, LoadingState, useToast } from '../ui'
import { PlanSummary, StrategyCard } from './StrategyCard'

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
        title={runId ? 'Make new plans' : 'Make plans'}
        description="The AI suggests five strategies, a solver turns each into exact bookings, and every booking is checked against the rules. The best 3 plans are shown for you to choose from."
        actions={
          <Button variant={alert.status === 'plans_ready' || runId ? 'secondary' : 'primary'} disabled={!canStart} loading={busy}
            onClick={() => start.mutate(undefined, {
              onSuccess: (r) => { setStarted(r.id); toast.success('Planning started. This takes about half a minute.') },
              onError: (e) => toast.error(e.message),
            })}>
            {busy ? 'Making plans...' : runId ? 'Make new plans' : 'Make plans'}
          </Button>
        }
      />
      <CardBody className="space-y-4">
        {!PLANNABLE.includes(alert.status) && alert.status !== 'planning' && (
          <p className="text-sm text-gray-600">New plans are not needed: this alert is {ALERT_STATUS_LABELS[alert.status].toLowerCase()}.</p>
        )}
        {runId === null ? (
          runs.isPending ? <LoadingState message="Loading earlier runs..." /> : <p className="text-sm text-gray-600">No plans yet. Press "Make plans" to get three options to choose from.</p>
        ) : run.isPending ? (
          <LoadingState message="Loading the run..." />
        ) : run.isError ? (
          <ErrorState title="Could not load the run" message={run.error.message} onRetry={() => run.refetch()} />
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
        <div className="h-2 rounded bg-gray-100"><div className="h-2 rounded bg-indigo-500 transition-all" style={{ width: `${pct}%` }} /></div>
      </div>
    )
  }
  if (run.status === 'failed') {
    return <ErrorState title="Plan generation failed" message={run.error ?? 'Something went wrong.'} />
  }
  const fallback = run.trace.some((t) => t.fallback)
  const providers = [...new Set(run.trace.map((t) => t.provider).filter(Boolean))].join(', ')
  return (
    <div className="space-y-4">
      {run.outcome?.status === 'no_valid_plans' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">No valid plans. {run.outcome.reason}</p>
      )}
    <details className="group space-y-5">
      <summary className="cursor-pointer select-none text-sm font-medium text-indigo-700 hover:underline">
        How these were made
      </summary>
      <div className="mt-4 space-y-5">
      <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
        <Badge tone={run.n_plans_valid > 0 ? 'success' : 'warning'}>{run.n_plans_valid} valid plan{run.n_plans_valid === 1 ? '' : 's'}</Badge>
        <span>{run.llm_calls} AI call{run.llm_calls === 1 ? '' : 's'}</span>
        <span>{formatNumber(run.total_tokens)} tokens</span>
        {run.duration_ms !== null && <span>{formatMs(run.duration_ms)}</span>}
        {providers && <span>by {providers}</span>}
        {fallback && <Badge tone="warning">AI unavailable: built-in strategies used</Badge>}
        <Link className="text-indigo-700 hover:underline" to={`/audit-log?run=${run.id}`}>Step-by-step timeline</Link>
        {run.explainer && (
          <span>
            Summary: {run.explainer.source === 'llm' ? `AI, ${formatNumber(run.explainer.tokens)} tokens` : 'template'}
            {run.explainer.attempts > 1 ? ` (${run.explainer.attempts} tries)` : ''}
          </span>
        )}
      </div>
      {run.ranking && (
        <p className="text-sm text-gray-600">
          {run.ranking.candidates} valid plan{run.ranking.candidates === 1 ? '' : 's'} compared; {run.ranking.non_dominated} could
          not be beaten on every measure at once{run.ranking.dropped_duplicates ? `, ${run.ranking.dropped_duplicates} exact copies dropped` : ''}
          {run.ranking.dropped_zero_gain ? `, ${run.ranking.dropped_zero_gain} that added nothing dropped` : ''}.
        </p>
      )}
      {run.trace.find((t) => t.round === 2 && t.error) && (
        <p className="text-sm text-gray-500">The AI could not improve the strategies this time, so the first round stands.</p>
      )}
      {run.rounds.map((g) => (
        <section key={g.round} className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            {g.round === 1 ? 'Round 1: first strategies' : 'Round 2: replacements after seeing the results'}
          </h3>
          <div className="grid gap-3 lg:grid-cols-2">
            {g.specs.map((s) => <StrategyCard key={s.id} s={s} round={g.round} />)}
          </div>
        </section>
      ))}
      {run.greedy && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Simple fill (for comparison)</h3>
          <p className="text-sm text-gray-600">Fills free seats with the drivers most likely to attend, then opens up to 2 sessions. No AI.</p>
          <PlanSummary plan={run.greedy} />
        </section>
      )}
      </div>
    </details>
    </div>
  )
}
