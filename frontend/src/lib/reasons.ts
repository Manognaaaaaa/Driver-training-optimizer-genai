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
