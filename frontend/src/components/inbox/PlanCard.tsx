import { useState } from 'react'
import { actionText, chanceChange, changes, fairnessText, gainText, tagLine, type RankedPlan } from '../../lib/inbox'
import { Badge, Button, Card } from '../ui'

const STATUS: Record<RankedPlan['status'], { label: string; tone: 'success' | 'neutral' | 'danger' | 'warning' } | null> = {
  proposed: null,
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  superseded: { label: 'Not chosen', tone: 'neutral' },
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="text-sm font-medium text-gray-900">{value}</dd>
    </div>
  )
}

export function PlanCard({ plan, canDecide, onApprove, onReject }: {
  plan: RankedPlan
  canDecide: boolean
  onApprove: () => void
  onReject: () => void
}) {
  const [open, setOpen] = useState(false)
  const s = plan.scores
  // A superseded plan with violations was refused at approval: the schedule changed under it.
  const status = plan.status === 'superseded' && plan.violations.length > 0
    ? { label: 'No longer fits', tone: 'warning' as const }
    : STATUS[plan.status]
  const decidable = canDecide && plan.status === 'proposed'
  return (
    <Card className={plan.status === 'approved' ? 'border-emerald-400 ring-1 ring-emerald-300' : undefined}>
      <div className="flex h-full flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">{tagLine(plan)}</Badge>
          {plan.source === 'greedy' && <Badge>Simple fill</Badge>}
          {status && <Badge tone={status.tone}>{status.label}</Badge>}
        </div>
        <div>
          <h3 className="text-sm font-semibold text-gray-900">{plan.headline ?? `Plan ${plan.rank}`}</h3>
          {plan.tradeoff && <p className="mt-1 text-sm text-gray-600">{plan.tradeoff}</p>}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <Stat label="Extra completions" value={gainText(s.expected_gain)} />
          <Stat label="Chance of hitting target" value={chanceChange(s.p_hit_before, s.p_hit_after)} />
          <Stat label="Booking changes" value={String(changes(s))} />
          <Stat label="New sessions" value={String(s.n_new_sessions)} />
          <div className="col-span-2"><Stat label="Fairness" value={fairnessText(s.fairness_gap)} /></div>
        </dl>
        <div>
          <button type="button" className="text-sm font-medium text-indigo-600 hover:underline" onClick={() => setOpen((v) => !v)}
            aria-expanded={open}>
            {open ? 'Hide' : 'Show'} the {plan.actions.length} change{plan.actions.length === 1 ? '' : 's'}
          </button>
          {open && (
            <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm text-gray-700">
              {plan.actions.map((a, i) => <li key={i} className="border-l-2 border-gray-200 pl-2">{actionText(a)}</li>)}
            </ul>
          )}
        </div>
        {plan.status === 'superseded' && plan.violations.length > 0 && (
          <ul className="list-disc space-y-0.5 rounded bg-amber-50 py-2 pl-6 pr-2 text-xs text-amber-800">
            {plan.violations.slice(0, 4).map((v, i) => <li key={i}>{v.message}</li>)}
          </ul>
        )}
        {decidable && (
          <div className="mt-auto flex gap-2 pt-1">
            <Button size="sm" onClick={onApprove}>Approve</Button>
            <Button size="sm" variant="secondary" onClick={onReject}>Reject</Button>
          </div>
        )}
      </div>
    </Card>
  )
}
