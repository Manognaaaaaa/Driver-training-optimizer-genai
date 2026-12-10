import { useState } from 'react'
import { actionText, chanceChange, chanceNote, fairnessText, gainText, type RankedPlan } from '../../lib/inbox'
import { Badge, Button, Card, cn } from '../ui'
import { W, plain } from '../../lib/wording'

const STATUS: Record<RankedPlan['status'], { label: string; tone: 'success' | 'neutral' | 'danger' | 'warning' } | null> = {
  proposed: null,
  approved: { label: 'In use', tone: 'success' },
  rejected: { label: 'Turned down', tone: 'neutral' },
  superseded: { label: 'Not chosen', tone: 'neutral' },
}

const PREVIEW = 4

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="shrink-0 text-sm text-gray-600">{label}</dt>
      <dd className={cn('text-right text-sm tabular-nums text-gray-900', strong && 'font-semibold')}>{value}</dd>
    </div>
  )
}

/** One plan: the trade-off tag as the title, the same numbers in the same order on every card, then what it does. */
export function PlanCard({ plan, canDecide, recommended, busy, showTradeoff = true, onApprove, onReject }: {
  plan: RankedPlan
  /** The template trade-off only repeats the numbers above it; show the AI's. */
  showTradeoff?: boolean
  canDecide: boolean
  recommended: boolean
  busy?: boolean
  onApprove: () => void
  onReject: () => void
}) {
  const [all, setAll] = useState(false)
  const s = plan.scores
  // A superseded plan with violations was refused at approval: the schedule changed under it.
  const status = plan.status === 'superseded' && plan.violations.length > 0
    ? { label: 'No longer fits', tone: 'warning' as const }
    : STATUS[plan.status]
  const decidable = canDecide && plan.status === 'proposed'
  const note = chanceNote(s)
  const shown = all ? plan.actions : plan.actions.slice(0, PREVIEW)
  const titleId = `plan-${plan.id}-title`
  return (
    <Card aria-labelledby={titleId} data-tour="option"
      className={cn('flex flex-col lg:row-span-5 lg:grid lg:grid-rows-subgrid lg:gap-0', plan.status === 'approved' && 'border-emerald-500 ring-1 ring-emerald-400',
        decidable && recommended && 'border-indigo-300')}>
      <div className="space-y-1 border-b border-gray-200 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 id={titleId} className="text-base font-semibold text-gray-900">{plan.tag || `${W.option} ${plan.rank}`}</h3>
          {status && <Badge tone={status.tone}>{status.label}</Badge>}
        </div>
        {(plan.extra_tags.length > 0 || plan.source === 'greedy') && (
          <p className="text-xs text-gray-600">
            {plan.extra_tags.length > 0 && <>Also: {plan.extra_tags.join(', ')}. </>}
            {plan.source === 'greedy' && 'Made by simply filling free seats, without the AI.'}
          </p>
        )}
        {plan.headline && <p className="text-sm text-gray-700">{plain(plan.headline)}</p>}
      </div>

      <dl className="divide-y divide-gray-100 px-4 pt-3">
        <Row label="Extra completions" value={gainText(s.expected_gain)} strong />
        <Row label="Chance of hitting target" value={chanceChange(s.p_hit_before, s.p_hit_after)} strong />
        <Row label="New sessions" value={String(s.n_new_sessions)} />
        <Row label="Drivers booked" value={String(s.n_enrolls)} />
        <Row label="Drivers moved" value={String(s.n_moves)} />
        <Row label="Fairness" value={fairnessText(s.fairness_gap)} />
      </dl>
      <div className="space-y-2 px-4 pt-2">
        {note && <p className="text-xs text-gray-600">{note}</p>}
        {showTradeoff && plan.tradeoff && <p className="text-sm text-gray-700"><span className="font-medium">Trade-off:</span> {plain(plan.tradeoff)}</p>}
      </div>
      <div className="px-4 pt-3">
        <h4 className="text-sm font-medium text-gray-900">What this option does</h4>
        <ul className="mt-1 max-h-72 space-y-1 overflow-y-auto text-sm text-gray-700">
          {shown.map((a, i) => <li key={i} className="border-l-2 border-gray-200 pl-2">{actionText(a)}.</li>)}
        </ul>
        {plan.actions.length > PREVIEW && (
          <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)}
            className="mt-1 rounded text-sm font-medium text-indigo-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
            {all ? 'Show fewer' : `Show all ${plan.actions.length} changes`}
          </button>
        )}
      </div>
      <div className="flex flex-col justify-end gap-2 p-4">
        {plan.status === 'superseded' && plan.violations.length > 0 && (
          <ul className="list-disc space-y-0.5 rounded bg-amber-50 py-2 pl-6 pr-2 text-xs text-amber-900">
            {plan.violations.slice(0, 4).map((v, i) => <li key={i}>{v.message}</li>)}
          </ul>
        )}
        {decidable && (
          <div className="flex items-center gap-2">
            <Button variant={recommended ? 'primary' : 'secondary'} loading={busy} onClick={onApprove}>{W.useOption}</Button>
            <Button variant="ghost" onClick={onReject}>{W.notThisOne}</Button>
          </div>
        )}
      </div>
    </Card>
  )
}
