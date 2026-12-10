import { useState } from 'react'
import { formatPercent } from '../../lib/format'
import { SPEC_STATUS, capsText, leverLabel, sourceLabel, weightShares, type RunPlan, type RunSpec } from '../../lib/planner'
import { Badge, Button, HelpTip, cn } from '../ui'

export function WeightBars({ weights }: { weights: RunSpec['spec']['weights'] }) {
  return (
    <div className="space-y-1">
      {weightShares(weights).map((w) => (
        <div key={w.key} className="flex items-center gap-2 text-xs">
          <span className="w-36 shrink-0 text-gray-600">{w.label}</span>
          <div className="h-2 flex-1 rounded bg-gray-100">
            <div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.round(w.share * 100)}%` }} />
          </div>
          <span className="w-9 text-right tabular-nums text-gray-500">{Math.round(w.share * 100)}%</span>
        </div>
      ))}
    </div>
  )
}

export function PlanSummary({ plan }: { plan: RunPlan }) {
  const [open, setOpen] = useState(false)
  if (!plan.n_actions) {
    return (
      <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
        No plan: {plan.reason ?? 'the solver found nothing to change.'}
      </p>
    )
  }
  const s = plan.scores
  const groups = Object.entries(s.changes_by_shift ?? {}).map(([k, v]) => `${v} ${k}`).join(', ')
  return (
    <div className={cn('rounded-lg border p-3', plan.status === 'superseded' ? 'border-gray-200 bg-gray-50' : 'border-indigo-100 bg-indigo-50/40')}>
      <div className="flex flex-wrap items-center gap-2">
        {plan.is_valid ? <Badge tone="success">Passes every rule</Badge> : <Badge tone="danger">Breaks a rule</Badge>}
        {plan.status === 'superseded' && <Badge>Not offered after round 2</Badge>}
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-gray-500">Extra completions</dt><dd className="font-medium">+{Math.round(s.expected_gain)}</dd></div>
        <div><dt className="text-xs text-gray-500">Chance to hit target</dt><dd>{formatPercent(s.p_hit_before)} to {formatPercent(s.p_hit_after)}</dd></div>
        <div><dt className="text-xs text-gray-500">New sessions</dt><dd>{s.n_new_sessions} ({s.trainer_hours} trainer hours)</dd></div>
        <div><dt className="text-xs text-gray-500">Drivers enrolled</dt><dd>{s.n_enrolls}</dd></div>
        <div><dt className="text-xs text-gray-500">Drivers moved</dt><dd>{s.n_moves}</dd></div>
        <div><dt className="text-xs text-gray-500">Changes by shift</dt><dd>{groups || '-'}</dd></div>
      </dl>
      {plan.violations.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-sm text-red-700">{plan.violations.map((v, i) => <li key={i}>{v}</li>)}</ul>
      )}
      {plan.actions && plan.actions.length > 0 && (
        <div className="mt-2">
          <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>{open ? 'Hide changes' : `Show ${plan.n_actions} changes`}</Button>
          {open && (
            <ul className="mt-1 max-h-64 space-y-0.5 overflow-y-auto text-sm text-gray-700">
              {plan.actions.map((a, i) => (
                <li key={i}>
                  {a.type === 'add_session' && <>Add a {a.label?.replace(/^new session /, 'session on ')} with {a.trainer} ({a.capacity} seats)</>}
                  {a.type === 'enroll_driver' && <>Enroll {a.driver?.name} ({a.driver?.employee_code}, {a.driver?.shift} shift) in {a.to}</>}
                  {a.type === 'move_driver' && <>Move {a.driver?.name} ({a.driver?.employee_code}) from {a.from} to {a.to}</>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export function StrategyCard({ s, round }: { s: RunSpec; round: number }) {
  const status = SPEC_STATUS[s.status] ?? SPEC_STATUS.active
  const spec = s.spec
  const isReplacement = round === 2
  return (
    <div className={cn('space-y-3 rounded-lg border bg-white p-4', isReplacement ? 'border-indigo-300' : 'border-gray-200',
      (s.status === 'replaced' || s.status === 'dropped') && 'opacity-75')}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold text-gray-900">{spec.name ?? 'Unnamed AI idea'}</h4>
        <HelpTip label="About this AI idea">A strategy ("AI idea") is a general approach. The bars show what the AI asked the scheduler to care about most; the scheduler then picks the exact drivers and sessions.</HelpTip>
        {isReplacement && <Badge>New in round 2</Badge>}
        <Badge tone={status.tone}>{status.label}</Badge>
        <Badge>{sourceLabel(s.source)}</Badge>
      </div>
      {spec.rationale && <p className="text-sm text-gray-700">{spec.rationale}</p>}
      {isReplacement && s.note && <p className="text-sm text-indigo-800">Why it was added: {s.note}</p>}
      {!isReplacement && s.note && (s.status === 'invalid' || s.status === 'duplicate') && (
        <p className="text-sm text-gray-600">{s.status === 'invalid' ? `Not used: ${s.note}` : s.note}</p>
      )}
      {spec.levers && (
        <div className="flex flex-wrap gap-1">
          {spec.levers.map((l) => <Badge key={l} tone="neutral">{leverLabel(l)}</Badge>)}
          {spec.target_shift && spec.target_shift !== 'any' && <Badge tone="warning">Only {spec.target_shift} shift</Badge>}
        </div>
      )}
      {spec.weights && <WeightBars weights={spec.weights} />}
      {spec.caps && <p className="text-xs text-gray-500">{capsText(spec.caps).join('. ')}.</p>}
      {s.plan && <PlanSummary plan={s.plan} />}
    </div>
  )
}
