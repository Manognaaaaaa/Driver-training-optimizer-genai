import { Link } from 'react-router-dom'
import { formatDate } from '../../lib/format'
import { calendarLink, plural, type Approved } from '../../lib/inbox'
import { optionTitle } from '../../lib/options'
import { Callout } from '../ui'

const pct = (p: number) => `${Math.round(p * 100)}%`

/** What changed once an option was used, as plain lines. Lines with nothing to say are left out. */
export function approvedLines(a: Approved): string[] {
  const lines: string[] = []
  if (a.sessions_created) lines.push(`${plural(a.sessions_created, 'session')} added`)
  if (a.bookings) lines.push(`${plural(a.bookings, 'driver')} booked`)
  if (a.moves) lines.push(`${plural(a.moves, 'driver')} moved to better times`)
  lines.push(`Chance to hit the target: ${pct(a.p_hit_before)} before, ${pct(a.p_hit_after)} after`)
  lines.push(`Expected by 31 Dec: ${Math.round(a.projected_before)} before, ${Math.round(a.projected_after)} after`)
  return lines
}

/** The success state after an option is used: what changed, and a link to exactly those sessions on the schedule. */
export function ApprovalBanner({ approved }: { approved: Approved }) {
  const link = calendarLink(approved)
  const name = approved.tag ? optionTitle(approved.tag, 1) : null
  return (
    <Callout
      tone="success"
      title={name ? `Option in use: ${name}` : 'Option in use'}
      action={link && (
        <Link to={link} className="inline-block rounded-lg bg-white px-3.5 py-2 text-small font-medium text-emerald-900 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
          See it on the schedule
        </Link>
      )}
    >
      <p>Used on {formatDate(approved.at)}. The schedule and the Google Calendar were updated.</p>
      <ul className="mt-1.5 list-disc space-y-0.5 pl-5" data-testid="approved-lines">
        {approvedLines(approved).map((l) => <li key={l} className="tabular-nums">{l}</li>)}
      </ul>
    </Callout>
  )
}
