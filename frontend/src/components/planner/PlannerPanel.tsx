import { RefreshCw, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isRunning, useAlertRuns, usePlannerRun, useStartRun, type PlannerRun } from '../../lib/planner'
import { W } from '../../lib/wording'
import type { Alert } from '../../lib/tracking'
import { Button, Callout, Card, CardBody, CardHeader, ConfirmDialog, ErrorState, Skeleton, useToast } from '../ui'
import { HowAiMadeThese } from '../howAiMade/HowAiMadeThese'
import { MakingOptions } from '../problem/MakingOptions'

const PLANNABLE = ['open', 'rejected', 'no_valid_plans', 'plans_ready']

/**
 * The bottom of the Problem page: ask for options (or new ones, after a confirm), watch them being made, and the
 * folded "How the AI made these options". `newRequest` goes up when another part of the page asks for new options.
 */
export function PlannerPanel({ alert, newRequest = 0 }: { alert: Alert; newRequest?: number }) {
  const runs = useAlertRuns(alert.id)
  const [started, setStarted] = useState<number | null>(null)
  const runId = started ?? runs.data?.[0]?.id ?? null    // the run just started, else the latest one
  const run = usePlannerRun(runId)
  const start = useStartRun(alert.id)
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)

  const running = start.isPending || isRunning(run.data) || alert.status === 'planning'
  const plannable = PLANNABLE.includes(alert.status)
  const canStart = plannable && !running
  const hasOptions = alert.status === 'plans_ready'

  const go = () => start.mutate(undefined, {
    onSuccess: (r) => { setConfirming(false); setStarted(r.id); toast.success('Making options. This takes about a minute.') },
    onError: (e) => { setConfirming(false); toast.error(e.message) },
  })
  const ask = () => (hasOptions ? setConfirming(true) : go())

  // "Make new options" pressed elsewhere on the page (for example on the out-of-date warning).
  const seen = useRef(newRequest)
  const askRef = useRef(ask)
  useEffect(() => { askRef.current = ask })
  useEffect(() => {
    if (newRequest === seen.current) return
    seen.current = newRequest
    if (canStart) askRef.current()
  }, [newRequest, canStart])

  const done = run.data && !isRunning(run.data) ? run.data : null
  // Once an option is in use there is nothing to ask for: only show how the options were made.
  if (!plannable && !running) {
    return done && done.status !== 'failed' ? <Card><CardBody><HowAiMadeThese run={done} /></CardBody></Card> : null
  }
  const label = hasOptions || runId ? W.makeOptions : 'Find options'
  return (
    <Card role="region" aria-labelledby="planner-title">
      <CardHeader
        icon={hasOptions ? <RefreshCw /> : <Sparkles />}
        title={<span id="planner-title">{running ? 'Making options' : label}</span>}
        description={hasOptions && !running
          ? 'Not happy with these? The AI can try again with today\'s numbers. The new options replace the ones above.'
          : 'The AI suggests ways to catch up, the scheduler books the exact drivers, and every booking is checked against the rules. You get the best 3.'}
        actions={!running && plannable && (
          <Button variant={hasOptions ? 'secondary' : 'primary'} disabled={!canStart} onClick={ask}>{label}</Button>
        )}
      />
      <CardBody className="space-y-4">
        {running ? (
          <MakingOptions progress={run.data?.progress} />
        ) : run.isError ? (
          <ErrorState title="Could not load the options" message={run.error.message} onRetry={() => run.refetch()} />
        ) : runId !== null && run.isPending ? (
          <Skeleton className="h-6 w-1/2" />
        ) : done ? (
          <Finished run={done} />
        ) : !plannable ? null : (
          <p className="text-small text-gray-600">No options yet. Press "{label}" to get three to choose from.</p>
        )}
      </CardBody>
      <ConfirmDialog
        open={confirming}
        title={`${W.makeOptions}?`}
        tone="primary"
        confirmLabel={W.makeOptions}
        busy={start.isPending}
        message="This replaces the options above. It takes about a minute."
        onConfirm={go}
        onCancel={() => setConfirming(false)}
      />
    </Card>
  )
}

function Finished({ run }: { run: PlannerRun }) {
  if (run.status === 'failed') return <Callout tone="danger" title="Could not make options">{run.error ?? 'Something went wrong. Try again.'}</Callout>
  return (
    <div className="space-y-4">
      {run.outcome?.status === 'no_valid_plans' && (
        <Callout tone="warning" title="No workable option">{run.outcome.reason ?? 'No option passed the booking rules.'}</Callout>
      )}
      <HowAiMadeThese run={run} />
    </div>
  )
}
