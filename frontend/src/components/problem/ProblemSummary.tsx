import { CalendarX, Gauge, TrendingDown, TrendingUp, UserMinus, Users, Armchair, Trophy, Hourglass, type LucideIcon } from 'lucide-react'
import { problemSentence, chanceNow } from '../../lib/problems'
import { shortReason } from '../../lib/reasons'
import type { Alert, Reason } from '../../lib/tracking'
import { Card, ChanceMeter, ProgressRing, STATUSES, statusForRisk } from '../ui'

const ICONS: Record<string, LucideIcon> = {
  seats_short: Armchair,
  low_fill: Armchair,
  low_show_up: UserMinus,
  pool_short: Users,
  pool_tight: Users,
  behind_pace: TrendingDown,
  ahead_of_pace: TrendingUp,
  achieved: Trophy,
  few_sessions: Hourglass,
}

/** The reasons worth a bullet: at most 4, without the "expected by 31 Dec" one that the card already shows as a number. */
export function summaryReasons(reasons: Reason[] | undefined): Reason[] {
  return (reasons ?? []).filter((r) => r.code !== 'projected_short').slice(0, 4)
}

/** The top of the Problem page: one sentence, done against target, where it is likely to end up, today's chance, and why. */
export function ProblemSummary({ a }: { a: Alert }) {
  const d = a.details
  const latest = d.latest
  const projected = latest?.projected ?? d.projected
  const chance = chanceNow(a)
  const tone = STATUSES[statusForRisk(latest?.risk_level ?? a.risk_level)].tone
  const reasons = summaryReasons(d.reasons)
  return (
    <Card role="region" aria-labelledby="problem-summary">
      <div className="space-y-5 p-5">
        <h2 id="problem-summary" className="text-title text-gray-900">{problemSentence({ ...a, risk_level: latest?.risk_level ?? a.risk_level })}</h2>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
          {d.attended !== undefined && d.target !== undefined && (
            <ProgressRing value={d.attended} target={d.target} tone={tone} size={88} caption={`${d.attended} of ${d.target} done`} />
          )}
          <div className="min-w-0 flex-1 basis-64 space-y-4">
            {projected !== undefined && (
              <p className="flex items-center gap-2 text-body text-gray-800">
                <Gauge className="h-5 w-5 shrink-0 text-gray-500" aria-hidden="true" />
                <span>
                  Expected by 31 Dec: <span className="font-semibold tabular-nums">{Math.round(projected)}</span>
                  {d.low !== undefined && d.high !== undefined && !latest && (
                    <span className="text-gray-600 tabular-nums"> ({Math.round(d.low)} to {Math.round(d.high)})</span>
                  )}
                  {d.target !== undefined && <span className="text-gray-600"> against a target of {d.target}</span>}
                </span>
              </p>
            )}
            {chance !== null && <ChanceMeter after={chance} label="Chance to hit the target today" className="max-w-md" />}
          </div>
        </div>
        {reasons.length > 0 && (
          <div>
            <h3 className="text-small font-semibold text-gray-900">Why</h3>
            <ul className="mt-2 grid gap-2 sm:grid-cols-2">
              {reasons.map((r, i) => {
                const Icon = ICONS[r.code] ?? CalendarX
                return (
                  <li key={i} className="flex items-start gap-2 rounded-lg bg-gray-50 px-3 py-2 text-small text-gray-800">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                    {shortReason(r)}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
    </Card>
  )
}
