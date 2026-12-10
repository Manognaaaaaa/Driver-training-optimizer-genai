import { useState } from 'react'
import { ApiError } from '../../lib/api'
import { chanceChange, tagLine, useAlertPlans, useDecisions, type AlertMessage, type RankedPlan } from '../../lib/inbox'
import type { Alert } from '../../lib/tracking'
import { Badge, Button, Card, CardBody, ConfirmDialog, ErrorState, Field, LoadingState, Modal, useToast } from '../ui'
import { ApprovalBanner } from './ApprovalBanner'
import { PlanCard } from './PlanCard'
import { W, plain } from '../../lib/wording'

function MessageCard({ m }: { m: AlertMessage }) {
  return (
    <Card>
      <CardBody className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="text-base font-semibold text-gray-900">{plain(m.title)}</h2>
          {m.source === 'llm'
            ? <Badge>Written by AI, checked against the data</Badge>
            : <Badge>Standard wording</Badge>}
        </div>
        <p className="text-sm text-gray-700">{plain(m.summary)}</p>
        {m.bullets.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-gray-600">
            {m.bullets.map((b, i) => <li key={i}>{plain(b)}</li>)}
          </ul>
        )}
        {m.source === 'template' && (
          <p className="text-xs text-gray-600">
            {m.grounding?.ok === false
              ? "The AI's text did not match the numbers, so the standard wording is shown instead."
              : 'The AI was not available, so the standard wording is shown instead.'}
          </p>
        )}
      </CardBody>
    </Card>
  )
}

type Dialog = { kind: 'approve'; plan: RankedPlan } | { kind: 'reject'; plan: RankedPlan } | { kind: 'reject_all' } | null

/** The AI message, the up to 3 ranked plans side by side, and the trainer's decision. */
export function DecisionPanel({ alert }: { alert: Alert }) {
  const plans = useAlertPlans(alert.id)
  const { approve, reject, rejectAll } = useDecisions(alert.id)
  const toast = useToast()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [reason, setReason] = useState('')
  const [refused, setRefused] = useState<{ message: string; violations: string[] } | null>(null)

  if (plans.isPending) return <LoadingState message="Loading the options..." />
  if (plans.isError) return <ErrorState title="Could not load the options" message={plans.error.message} onRetry={() => plans.refetch()} />
  const data = plans.data
  if (data.plans.length === 0) return null

  const canDecide = alert.status === 'plans_ready'
  const close = () => { setDialog(null); setReason('') }

  const doApprove = (plan: RankedPlan) => {
    setRefused(null)
    approve.mutate(plan.id, {
      onSuccess: (r) => {
        close()
        toast.success(`Option in use: ${r.sessions_created} new session${r.sessions_created === 1 ? '' : 's'}, ` +
          `${r.bookings} booking${r.bookings === 1 ? '' : 's'}, ${r.moves} move${r.moves === 1 ? '' : 's'}. ` +
          `Chance of hitting target now ${chanceChange(r.p_hit_before, r.p_hit_after)}.`)
      },
      onError: (e) => {
        close()
        if (e instanceof ApiError && e.code === 'plan_stale') {
          const v = (e.data.violations as { message: string }[] | undefined) ?? []
          setRefused({ message: e.message, violations: v.map((x) => x.message) })
        } else {
          toast.error(e.message)
        }
      },
    })
  }

  const doReject = () => {
    if (dialog?.kind === 'reject') {
      reject.mutate({ planId: dialog.plan.id, reason: reason.trim() }, {
        onSuccess: () => { close(); toast.success('Option turned down.') },
        onError: (e) => toast.error(e.message),
      })
    } else if (dialog?.kind === 'reject_all') {
      rejectAll.mutate(reason.trim(), {
        onSuccess: () => { close(); toast.success('All options turned down. You can ask for new ones.') },
        onError: (e) => toast.error(e.message),
      })
    }
  }

  const approved = data.approved
  return (
    <div className="space-y-4">
      {data.message && <MessageCard m={data.message} />}
      {approved && <ApprovalBanner approved={approved} />}
      {refused && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
          <p className="font-medium">{refused.message}</p>
          {refused.violations.length > 0 && (
            <ul className="mt-1 list-disc pl-5">{refused.violations.slice(0, 5).map((v, i) => <li key={i}>{v}</li>)}</ul>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-gray-900">
            {data.plans.length === 1 ? 'The best option' : `The best ${data.plans.length} options`}
          </h2>
          {canDecide && (
            <p className="text-sm text-gray-600">
              Each option is a different trade-off. Every change has passed the rule check.
              {data.plans.length > 1 && ' The first one gives the highest chance of hitting the target.'}
            </p>
          )}
        </div>
        {canDecide && (
          <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'reject_all' })}>{W.noneOfThese}</Button>
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {data.plans.map((p) => (
          <PlanCard key={p.id} plan={p} canDecide={canDecide} recommended={p.rank === 1} showTradeoff={data.message?.source === 'llm'}
            busy={approve.isPending && dialog?.kind === 'approve' && dialog.plan.id === p.id}
            onApprove={() => setDialog({ kind: 'approve', plan: p })}
            onReject={() => setDialog({ kind: 'reject', plan: p })} />
        ))}
      </div>

      <ConfirmDialog
        open={dialog?.kind === 'approve'}
        title={`${W.useOption}?`}
        tone="primary"
        confirmLabel={W.useOption}
        busy={approve.isPending}
        message={dialog?.kind === 'approve' && (
          <div className="space-y-2">
            <p><span className="font-medium">{tagLine(dialog.plan)}</span>: {plain(dialog.plan.headline ?? '')}</p>
            <p>The {dialog.plan.actions.length} changes are checked again against today's schedule and then applied at once.
              New sessions are added to the schedule.</p>
          </div>
        )}
        onConfirm={() => dialog?.kind === 'approve' && doApprove(dialog.plan)}
        onCancel={close}
      />
      <Modal
        open={dialog?.kind === 'reject' || dialog?.kind === 'reject_all'}
        onClose={close}
        title={dialog?.kind === 'reject_all' ? 'Turn down all the options?' : 'Turn down this option?'}
        footer={
          <>
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button variant="danger" disabled={!reason.trim()} loading={reject.isPending || rejectAll.isPending} onClick={doReject}>
              Turn down
            </Button>
          </>
        }
      >
        <Field label="Why? (kept in the activity history)">
          <textarea className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" rows={3} maxLength={300}
            value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </div>
  )
}
