import type { Alert } from './tracking'
import { formatDate } from './format'

/** "3 May" from an ISO date or date-time. */
function dayMonth(iso: string): string {
  return formatDate(iso).split(' ').slice(1).join(' ')
}

/** "Follows alert #12, approved 3 May, not enough", or null for an alert that follows none. */
export function followsText(a: Pick<Alert, 'details'>): string | null {
  const f = a.details.follows
  if (!f) return null
  return `Follows problem #${f.alert_id}: the option used on ${dayMonth(f.approved_at)} was not enough`
}

/** "Plan was not enough, followed by alert #15", or null. */
export function followedByText(a: Pick<Alert, 'details'>): string | null {
  if (a.details.closed_as !== 'approved_insufficient') return null
  return a.details.followed_by
    ? `The option was not enough, followed by problem #${a.details.followed_by}`
    : 'The option was not enough'
}
