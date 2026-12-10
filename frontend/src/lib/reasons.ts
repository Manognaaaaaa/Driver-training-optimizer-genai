import { formatPercent } from './format'
import type { Reason } from './tracking'

const n = (r: Reason, key: string) => Number(r[key] ?? 0)

/** One plain-English sentence per forecast reason. Unknown codes fall back to the code itself. */
export function reasonText(r: Reason): string {
  switch (r.code) {
    case 'achieved':
      return `The target of ${n(r, 'target')} completions is already met (${n(r, 'attended')} so far).`
    case 'few_sessions':
      return `Only ${n(r, 'completed')} sessions have finished, so the expected total is still rough (it needs ${n(r, 'needed')}).`
    case 'behind_pace':
      return `Behind pace: ${n(r, 'attended')} completions so far, against ${n(r, 'pace')} expected by now.`
    case 'ahead_of_pace':
      return `Ahead of pace: ${n(r, 'attended')} completions so far, against ${n(r, 'pace')} expected by now.`
    case 'seats_short':
      return `Only ${n(r, 'seats_left')} seats are left in the year for ${n(r, 'gap')} completions still needed.`
    case 'pool_short':
      return `Only ${n(r, 'pool_left')} eligible drivers have not done this course, for ${n(r, 'gap')} completions still needed.`
    case 'pool_tight':
      return `Only ${n(r, 'pool_left')} eligible drivers are left for ${n(r, 'gap')} completions still needed, so almost all of them must finish.`
    case 'low_show_up':
      return `Show-up is ${formatPercent(n(r, 'value'))}, against ${formatPercent(n(r, 'fleet'))} across all courses.`
    case 'low_fill':
      return `Only ${formatPercent(n(r, 'value'))} of seats get booked.`
    case 'projected_short':
      return `Expected by 31 Dec: ${n(r, 'projected')} completions, short of the target of ${n(r, 'target')}.`
    default:
      return r.code.replace(/_/g, ' ')
  }
}

const pct = (r: Reason, key: string) => formatPercent(n(r, key))

/** The reason codes that explain each kind of shortfall, best first. */
const FOR_SHORTFALL: Record<string, string[]> = {
  capacity_gap: ['seats_short', 'low_fill'],
  attendance_gap: ['low_show_up'],
  pool_gap: ['pool_short', 'pool_tight'],
}

/** Used when the course has no shortfall: the reason that says the most, in this order. */
const GENERAL = ['achieved', 'few_sessions', 'seats_short', 'pool_short', 'pool_tight', 'low_show_up', 'low_fill', 'behind_pace', 'ahead_of_pace', 'projected_short']

/** One reason as a short line for a course card: "Not enough seats: 40 left for 52 still needed". */
export function shortReason(r: Reason): string {
  switch (r.code) {
    case 'achieved':
      return `Target met: ${n(r, 'attended')} done against ${n(r, 'target')}`
    case 'few_sessions':
      return `Too early to tell: only ${n(r, 'completed')} sessions finished so far`
    case 'seats_short':
      return `Not enough seats: ${n(r, 'seats_left')} left for ${n(r, 'gap')} still needed`
    case 'pool_short':
    case 'pool_tight':
      return `Running out of drivers: ${n(r, 'pool_left')} left to train for ${n(r, 'gap')} still needed`
    case 'low_show_up':
      return `Drivers are missing sessions: ${pct(r, 'value')} turn up, ${pct(r, 'fleet')} usual`
    case 'low_fill':
      return `Seats stay empty: only ${pct(r, 'value')} get booked`
    case 'behind_pace':
      return `Behind pace: ${n(r, 'attended')} done, ${n(r, 'pace')} expected by now`
    case 'ahead_of_pace':
      return `Ahead of pace: ${n(r, 'attended')} done, ${n(r, 'pace')} expected by now`
    default:
      return reasonText(r)
  }
}

/** The main reason a course is where it is, as one short line: the one that matches its shortfall first. Null when there is none. */
export function topReason(row: { reasons: Reason[]; shortfall_type: string | null }): string | null {
  if (row.reasons.length === 0) return null
  const order = [...(row.shortfall_type ? FOR_SHORTFALL[row.shortfall_type] ?? [] : []), ...GENERAL]
  const best = order.map((code) => row.reasons.find((r) => r.code === code)).find(Boolean) ?? row.reasons[0]
  return shortReason(best)
}

/** The reasons worth a bullet: at most 4, without the "expected by 31 Dec" one that the card already shows as a number. */
export function summaryReasons(reasons: Reason[] | undefined): Reason[] {
  return (reasons ?? []).filter((r) => r.code !== 'projected_short').slice(0, 4)
}
