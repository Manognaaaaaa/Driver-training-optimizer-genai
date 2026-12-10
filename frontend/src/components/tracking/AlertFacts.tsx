import { formatDate, formatPercent } from '../../lib/format'
import { reasonText } from '../../lib/reasons'
import { RISK_LABELS, SHORTFALL_HELP } from '../../lib/risk'
import type { Alert } from '../../lib/tracking'
import { Facts, Section } from '../../pages/master/shared'
import { Badge } from '../ui'
import { AlertStatusBadge, RiskBadge, ShortfallLabel } from './Badges'

/** The facts and reasons of one alert. Shared by the alerts drawer and the alert page. */
export function AlertFacts({ a }: { a: Alert }) {
  const d = a.details
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <RiskBadge level={a.risk_level} />
        <AlertStatusBadge status={a.status} />
        {a.stale && <Badge tone="warning">Numbers changed</Badge>}
      </div>
      <Facts
        items={[
          ['Main problem', <ShortfallLabel key="s" type={a.shortfall_type} />],
          ['Completed', `${d.attended ?? '-'} of ${d.target ?? '-'}`],
          ['Expected by 31 Dec', d.projected !== undefined ? `${Math.round(d.projected)} (${Math.round(d.low ?? 0)} to ${Math.round(d.high ?? 0)})` : '-'],
          ['Chance to hit target', d.p_hit !== undefined ? formatPercent(d.p_hit) : '-'],
          ['Opened', formatDate(a.opened_at)],
          ['Last updated', formatDate(a.updated_at)],
          ...(a.resolved_at ? [['Resolved', formatDate(a.resolved_at)] as [string, string]] : []),
        ]}
      />
      <p className="text-sm text-gray-600">{SHORTFALL_HELP[a.shortfall_type]}</p>
      {a.stale && d.latest && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Since the options were made, the expected total moved to {Math.round(d.latest.projected)} completions ({RISK_LABELS[d.latest.risk_level].toLowerCase()}).
        </p>
      )}
      <Section title="Why">
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
          {(d.reasons ?? []).map((r, i) => <li key={i}>{reasonText(r)}</li>)}
        </ul>
      </Section>
    </div>
  )
}
