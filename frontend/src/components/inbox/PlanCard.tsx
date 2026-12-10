import { ArrowRightLeft, CalendarPlus, CircleAlert, CircleCheck, Star, UserPlus, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { chanceNote, type RankedPlan } from '../../lib/inbox'
import { changeLines, fairnessLine, optionTitle, type ChangeLine } from '../../lib/options'
import { W, plain } from '../../lib/wording'
import { Button, Card, ChanceMeter, StatusPill, cn } from '../ui'

const LINE_ICONS: Record<ChangeLine['kind'], LucideIcon> = { book: UserPlus, move: ArrowRightLeft, add: CalendarPlus }

/** What happened to an option, when it can no longer be chosen. */
function optionStatus(plan: RankedPlan) {
  if (plan.status === 'approved') return <StatusPill status="approved" size="sm" />
  if (plan.status === 'rejected') return <StatusPill status="rejected" size="sm" />
  if (plan.status === 'superseded') return <StatusPill status="cancelled" size="sm" label={plan.violations.length ? 'No longer fits' : 'Not chosen'} />
  return null
}

/**
 * One option, laid out the same on every card so they line up side by side (a subgrid of 5 rows):
 * title, chance before and after, what it does, fairness and the AI's note, then the buttons.
 */
export function PlanCard({ plan, canDecide, recommended, busy, showTradeoff = true, onApprove, onReject, onShowChanges }: {
  plan: RankedPlan
  /** The template trade-off only repeats the numbers; show the AI's. */
  showTradeoff?: boolean
  canDecide: boolean
  recommended: boolean
  busy?: boolean
  onApprove: () => void
  onReject: () => void
  onShowChanges: () => void
}) {
  const s = plan.scores
  const decidable = canDecide && plan.status === 'proposed'
  const fair = fairnessLine(s)
  const note = chanceNote(s)
  const titleId = `option-${plan.id}-title`
  return (
    <Card role="group" aria-labelledby={titleId} data-tour="option" data-testid="option-card"
      className={cn('relative flex flex-col lg:row-span-5 lg:grid lg:grid-rows-subgrid lg:gap-0',
        plan.status === 'approved' && 'ring-2 ring-ok', decidable && recommended && 'ring-2 ring-brand-500')}>
      {/* 1. Title: wraps instead of being cut off */}
      <div className="space-y-1.5 px-5 pb-3 pt-5">
        {decidable && recommended && (
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-600 px-2.5 py-0.5 text-xs font-semibold text-white" data-testid="recommended">
            <Star className="h-3.5 w-3.5" aria-hidden="true" /> Recommended
          </span>
        )}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 id={titleId} className="text-section text-gray-900">{optionTitle(plan.tag, plan.rank)}</h3>
          {optionStatus(plan)}
        </div>
        {plan.extra_tags.length > 0 && <p className="text-xs text-gray-600">Also: {plan.extra_tags.map((t) => optionTitle(t, plan.rank)).join(', ')}</p>}
      </div>

      {/* 2. The chance before and after: the biggest thing on the card */}
      <div className="border-y border-gray-100 bg-gray-50/60 px-5 py-4">
        <ChanceMeter before={s.p_hit_before} after={s.p_hit_after} label="Chance to hit the target" className="[&_[data-testid=chance-after]]:text-xl" />
        {note && <p className="mt-2 text-xs text-gray-600">{note}</p>}
      </div>

      {/* 3. What it does */}
      <ul className="space-y-2 px-5 py-4" data-testid="change-lines">
        {changeLines(s).map((l) => {
          const Icon = LINE_ICONS[l.kind]
          return (
            <li key={l.kind} className="flex items-center gap-2 text-small text-gray-800">
              <Icon className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
              <span className="tabular-nums">{l.text}</span>
            </li>
          )
        })}
        {plan.actions.length > 0 && (
          <li>
            <button type="button" onClick={onShowChanges}
              className="rounded text-small font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600">
              See every change ({plan.actions.length})
            </button>
          </li>
        )}
      </ul>

      {/* 4. Fairness and the AI's note */}
      <div className="space-y-2 px-5 pb-4">
        <p className={cn('flex items-start gap-2 text-small', fair.warning ? 'text-amber-800' : 'text-emerald-800')} data-testid="fairness">
          {fair.warning
            ? <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            : <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          <span>
            {fair.text}
            {fair.warning && <> <Link to="/ai-checks?tab=fairness" className="font-medium underline">How fairness is checked</Link></>}
          </span>
        </p>
        {plan.headline && <p className="text-small text-gray-700">{plain(plan.headline)}</p>}
        {showTradeoff && plan.tradeoff && <p className="text-small text-gray-600">{plain(plan.tradeoff)}</p>}
        {plan.source === 'greedy' && <p className="text-xs text-gray-500">Made by simply filling free seats, without the AI.</p>}
      </div>

      {/* 5. Buttons, always at the bottom */}
      <div className="mt-auto flex flex-col justify-end gap-2 px-5 pb-5">
        {plan.status === 'superseded' && plan.violations.length > 0 && (
          <ul className="list-disc space-y-0.5 rounded-lg bg-watch-soft py-2 pl-6 pr-2 text-xs text-amber-900">
            {plan.violations.slice(0, 4).map((v, i) => <li key={i}>{v.message}</li>)}
          </ul>
        )}
        {decidable && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={recommended ? 'primary' : 'secondary'} loading={busy} onClick={onApprove}>{W.useOption}</Button>
            <Button variant="ghost" onClick={onReject}>{W.notThisOne}</Button>
          </div>
        )}
      </div>
    </Card>
  )
}
