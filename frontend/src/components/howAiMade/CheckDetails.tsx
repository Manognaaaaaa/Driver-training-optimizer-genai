import { Link } from 'react-router-dom'
import { formatTarget, formatValue, STATUS_LABEL, STATUS_TONE, type Metric, type RaiMetrics } from '../../lib/responsibleAi'
import { checkLabel, plain } from '../../lib/wording'
import { Badge, HelpTip } from '../ui'

/**
 * The technical detail behind the AI checks scorecard, folded away by default. This is one of the few places
 * allowed to use technical words (the check's original label and its name in the code), so it explains them with a HelpTip.
 */
export function TileDetails({ metrics, leaks }: { metrics: Metric[]; leaks?: RaiMetrics['leakage']['stored'] }) {
  return (
    <details className="mt-3 text-xs text-gray-600" data-help-section>
      <summary className="cursor-pointer select-none font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">Details</summary>
      <dl className="mt-2 space-y-2">
        {metrics.map((m) => (
          <div key={m.key} className="space-y-0.5">
            <dt className="flex items-center gap-1.5">
              <span>Original label: <span className="text-gray-800">{m.label}</span></span>
              <HelpTip label="About the original label">The wording the team used when the check was built. It may use technical words.</HelpTip>
            </dt>
            <dd className="flex items-center gap-1.5">
              <span>Based on: {m.n ?? '-'}</span>
              <HelpTip label="About this number">How many cases the check looked at. A small number means the result can still change a lot.</HelpTip>
            </dd>
            <dd className="flex items-center gap-1.5">
              <span>Technical name: <code className="text-gray-800">{m.key}</code></span>
              <HelpTip label="About the technical name">The name of this check in the app&apos;s code, for the team.</HelpTip>
            </dd>
            {m.note && <dd className="text-gray-500">{m.note}</dd>}
          </div>
        ))}
        {leaks && leaks.length > 0 && (
          <ul className="list-disc pl-5 text-red-700">
            {leaks.map((l) => <li key={l.call_id}>AI request {l.call_id} ({l.task}): {l.issues.join(', ')}</li>)}
          </ul>
        )}
      </dl>
    </details>
  )
}

/** Every check that is not on a tile, as one folded list. */
export function AllChecks({ metrics }: { metrics: Metric[] }) {
  if (metrics.length === 0) return null
  return (
    <details className="rounded-xl border border-gray-200 bg-white px-4 py-3" data-help-section>
      <summary className="cursor-pointer select-none text-sm font-medium text-gray-800">
        All checks ({metrics.length} more)
      </summary>
      <p className="mt-2 flex items-start gap-2 text-xs text-gray-600">
        <HelpTip label="About these checks">
          Smaller checks the team watches. The grey name under each one is its technical name in the code, for the team.
        </HelpTip>
        <span>Smaller checks behind the scorecard above.</span>
      </p>
      <ul className="mt-3 divide-y divide-gray-100">
        {metrics.map((m) => (
          <li key={m.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div className="min-w-0">
              <div className="text-gray-800">{checkLabel(m.key, m.label)}</div>
              <div className="text-xs text-gray-500">
                {formatTarget(m)}{m.n !== null && ` · based on ${m.n}`} · <code>{m.key}</code>
              </div>
              {m.note && <div className="text-xs text-gray-500">{plain(m.note)}</div>}
            </div>
            <div className="flex items-center gap-2">
              <span className="font-semibold tabular-nums text-gray-900">{formatValue(m)}</span>
              <Badge tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Badge>
              {m.link && <Link className="text-xs text-brand-700 underline underline-offset-2 hover:text-brand-900" to={m.link}>See more</Link>}
            </div>
          </li>
        ))}
      </ul>
    </details>
  )
}
