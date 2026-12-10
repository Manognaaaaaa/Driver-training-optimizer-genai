import { Link } from 'react-router-dom'
import { formatMs, formatNumber } from '../../lib/format'
import type { PlannerRun } from '../../lib/planner'
import { PATHS } from '../../routes'
import { Badge, HelpTip } from '../ui'
import { PlanSummary, StrategyCard } from './StrategyCard'

/**
 * "How the AI made these": the technical detail behind a set of options, folded away by default.
 * This is one of the few places allowed to use technical words, so it explains them with a HelpTip.
 */
export function HowAiMadeThese({ run }: { run: PlannerRun }) {
  const fallback = run.trace.some((t) => t.fallback)
  const providers = [...new Set(run.trace.map((t) => t.provider).filter(Boolean))].join(', ')
  return (
    <details className="group space-y-5" data-help-section>
      <summary className="cursor-pointer select-none text-small font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">
        How the AI made these options
      </summary>
      <div className="mt-4 space-y-5">
        <p className="flex items-start gap-2 text-sm text-gray-600">
          <HelpTip label="About these words">
            The AI suggests strategies (we call them AI ideas). A solver (the scheduler) turns each one into exact bookings,
            and a constraint checker (the rule check) tests every booking. Tokens are the pieces of text the AI reads and writes.
            Round 2 is the AI&apos;s second try after seeing how its first ideas scored.
          </HelpTip>
          <span>The AI suggests five strategies, a solver turns each into exact bookings, and the rule check tests every one.</span>
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
          <Badge tone={run.n_plans_valid > 0 ? 'success' : 'warning'}>{run.n_plans_valid} valid plan{run.n_plans_valid === 1 ? '' : 's'}</Badge>
          <span>{run.llm_calls} AI call{run.llm_calls === 1 ? '' : 's'}</span>
          <span>{formatNumber(run.total_tokens)} tokens</span>
          {run.duration_ms !== null && <span>{formatMs(run.duration_ms)}</span>}
          {providers && <span>by {providers}</span>}
          {fallback && <Badge tone="warning">AI unavailable: built-in strategies used</Badge>}
          <Link className="text-brand-700 underline underline-offset-2 hover:text-brand-900" to={`${PATHS.activity}?run=${run.id}`}>Step-by-step timeline</Link>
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
  )
}
