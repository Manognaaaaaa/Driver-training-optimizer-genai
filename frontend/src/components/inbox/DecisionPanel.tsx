import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { ApiError } from '../../lib/api'
import { plural, useAlertPlans, useDecisions, type AlertMessage, type RankedPlan } from '../../lib/inbox'
import { optionTitle, recommendedOption, verdict } from '../../lib/options'
import type { Alert } from '../../lib/tracking'
import { W, plain } from '../../lib/wording'
import { Button, Callout, Card, ConfirmDialog, ErrorState, Field, HelpTip, Modal, SkeletonCard, useToast } from '../ui'
import { ChangesDrawer } from './ChangesDrawer'
import { PlanCard } from './PlanCard'

const pct = (p: number) => `${Math.round(p * 100)}%`

/** The AI's message about the problem, with what "checked" means. */
function MessageCard({ m }: { m: AlertMessage }) {
  return (
    <Card role="region" aria-labelledby="ai-message">
      <div className="space-y-2 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="ai-message" className="flex items-center gap-2 text-section text-gray-900">
            <Sparkles className="h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
            {plain(m.title)}
          </h2>
          {m.source === 'llm' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800 ring-1 ring-inset ring-brand-200">
              AI-written, checked against the data
              <HelpTip label="What checked means">
                The app compared every number in this message with its own data before showing it. If they had not matched,
                you would see the standard wording instead.
              </HelpTip>
            </span>
          ) : (
            <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700">Standard wording</span>
          )}
        </div>
        <p className="text-body text-gray-800">{plain(m.summary)}</p>
        {m.bullets.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-small text-gray-700">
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
      </div>
    </Card>
  )
}

/** The before and after in the "Use this option" dialog. */
export function ConfirmSummary({ plan }: { plan: RankedPlan }) {
  const s = plan.scores
  const rows: [string, string, string][] = [
    ['Chance to hit the target', pct(s.p_hit_before), pct(s.p_hit_after)],
    ['New sessions', 'none', s.n_new_sessions ? `adds ${s.n_new_sessions}` : 'none'],
    ['Bookings', 'as now', s.n_enrolls ? `adds ${s.n_enrolls}` : 'as now'],
  ]
  if (s.n_moves) rows.push(['Drivers moved', 'none', `moves ${s.n_moves}`])
  return (
    <div className="space-y-3" data-testid="confirm-summary">
      <p><span className="font-medium">{optionTitle(plan.tag, plan.rank)}</span>{plan.headline ? `: ${plain(plan.headline)}` : ''}</p>
      <table className="w-full text-small">
        <thead>
          <tr className="text-left text-xs text-gray-500"><th className="py-1 font-medium" scope="col"><span className="sr-only">What</span></th><th className="py-1 font-medium" scope="col">Now</th><th className="py-1 font-medium" scope="col">After</th></tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map(([what, before, after]) => (
            <tr key={what}>
              <th scope="row" className="py-1.5 pr-3 text-left font-normal text-gray-700">{what}</th>
              <td className="py-1.5 pr-3 tabular-nums text-gray-600">{before}</td>
              <td className="py-1.5 tabular-nums font-semibold text-gray-900">{after}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>This updates the schedule and the Google Calendar.</p>
    </div>
  )
}

type Dialog = { kind: 'approve'; plan: RankedPlan } | { kind: 'reject'; plan: RankedPlan } | { kind: 'reject_all' } | null

/** The AI message, "Choose one option" with a verdict, the options side by side, and the choice. */
export function DecisionPanel({ alert }: { alert: Alert }) {
  const plans = useAlertPlans(alert.id)
  const { approve, reject, rejectAll } = useDecisions(alert.id)
  const toast = useToast()
  const [dialog, setDialog] = useState<Dialog>(null)
  const [changes, setChanges] = useState<RankedPlan | null>(null)
  const [reason, setReason] = useState('')
  const [refused, setRefused] = useState<{ violations: string[] } | null>(null)

  if (plans.isPending) return <SkeletonCard />
  if (plans.isError) return <ErrorState title="Could not load the options" message={plans.error.message} onRetry={() => plans.refetch()} />
  const data = plans.data
  if (data.plans.length === 0) return data.message ? <MessageCard m={data.message} /> : null

  const canDecide = alert.status === 'plans_ready'
  const recommended = canDecide ? recommendedOption(data.plans) : null
  const best = Math.max(...data.plans.filter((p) => p.status === 'proposed').map((p) => p.scores.p_hit_after), 0)
  const v = verdict(best)
  const close = () => { setDialog(null); setReason('') }

  const doApprove = (plan: RankedPlan) => {
    setRefused(null)
    approve.mutate(plan.id, {
      onSuccess: (r) => {
        close()
        const added = [r.sessions_created && plural(r.sessions_created, 'session'), r.bookings && plural(r.bookings, 'booking')].filter(Boolean).join(' and ')
        toast.success(`Option used.${added ? ` ${added} added.` : ''}`)
        // The page scrolls inside <main>, so bring the success message at the top into view.
        document.querySelector('main')?.scrollTo({ top: 0, behavior: 'smooth' })
      },
      onError: (e) => {
        close()
        if (e instanceof ApiError && e.code === 'plan_stale') {
          const vs = (e.data.violations as { message: string }[] | undefined) ?? []
          setRefused({ violations: vs.map((x) => x.message) })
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

  return (
    <div className="space-y-4">
      {data.message && <MessageCard m={data.message} />}
      {refused && (
        <Callout tone="warning" title="That option no longer fits the schedule, so nothing was changed">
          <p>Something it needs was booked after the options were made. Choose another option, or make new ones below.</p>
          {refused.violations.length > 0 && <ul className="mt-1 list-disc pl-5">{refused.violations.slice(0, 5).map((x, i) => <li key={i}>{plain(x)}</li>)}</ul>}
        </Callout>
      )}

      <section aria-labelledby="choose-title" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="choose-title" className="text-title text-gray-900">{canDecide ? 'Choose one option' : 'The options'}</h2>
            {canDecide && <p className="text-body text-gray-700">Nothing changes until you choose. You can also say no to all.</p>}
          </div>
          {canDecide && <Button variant="ghost" onClick={() => setDialog({ kind: 'reject_all' })}>{W.noneOfThese}</Button>}
        </div>
        {canDecide && <Callout tone={v.tone} title={v.text} />}
        <div className="grid gap-4 lg:grid-cols-3" data-testid="option-grid">
          {data.plans.map((p) => (
            <PlanCard key={p.id} plan={p} canDecide={canDecide} recommended={recommended?.id === p.id} showTradeoff={data.message?.source === 'llm'}
              busy={approve.isPending && dialog?.kind === 'approve' && dialog.plan.id === p.id}
              onApprove={() => setDialog({ kind: 'approve', plan: p })}
              onReject={() => setDialog({ kind: 'reject', plan: p })}
              onShowChanges={() => setChanges(p)} />
          ))}
        </div>
      </section>

      <ChangesDrawer plan={changes} onClose={() => setChanges(null)} />
      <ConfirmDialog
        open={dialog?.kind === 'approve'}
        title={`${W.useOption}?`}
        tone="primary"
        confirmLabel={W.useOption}
        busy={approve.isPending}
        message={dialog?.kind === 'approve' && <ConfirmSummary plan={dialog.plan} />}
        onConfirm={() => dialog?.kind === 'approve' && doApprove(dialog.plan)}
        onCancel={close}
      />
      <Modal
        open={dialog?.kind === 'reject' || dialog?.kind === 'reject_all'}
        onClose={close}
        title={dialog?.kind === 'reject_all' ? 'Say no to all the options?' : 'Say no to this option?'}
        footer={
          <>
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button variant="danger" disabled={!reason.trim()} loading={reject.isPending || rejectAll.isPending} onClick={doReject}>
              {dialog?.kind === 'reject_all' ? 'Say no to all' : W.notThisOne}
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
