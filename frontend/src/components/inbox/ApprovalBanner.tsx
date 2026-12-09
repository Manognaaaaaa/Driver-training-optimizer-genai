import { Link } from 'react-router-dom'
import { formatDate } from '../../lib/format'
import { calendarLink, chanceChange, plural, type Approved } from '../../lib/inbox'

/** What an approved plan changed, with a link to exactly those sessions in the calendar. */
export function ApprovalBanner({ approved }: { approved: Approved }) {
  const link = calendarLink(approved)
  const facts: [string, string][] = [
    ['Sessions added', String(approved.sessions_created)],
    ['Drivers booked', String(approved.bookings)],
    ['Drivers moved', String(approved.moves)],
    ['Forecast for 31 Dec', `${Math.round(approved.projected_before)} → ${Math.round(approved.projected_after)}`],
    ['Chance of hitting target', chanceChange(approved.p_hit_before, approved.p_hit_after)],
  ]
  return (
    <section role="status" aria-labelledby="approval-title" className="rounded-lg border border-emerald-300 bg-emerald-50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="approval-title" className="text-base font-semibold text-emerald-900">
            Plan approved{approved.tag ? `: ${approved.tag}` : ''}
          </h2>
          <p className="text-sm text-emerald-900">
            Applied on {formatDate(approved.at)}. {plural(approved.sessions_created + approved.bookings + approved.moves, 'change')} made
            to the schedule; new sessions are queued for Google Calendar.
          </p>
        </div>
        {link && (
          <Link to={link}
            className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-emerald-900 ring-1 ring-emerald-300 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
            See these sessions in the calendar
          </Link>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {facts.map(([label, value]) => (
          <div key={label} className="rounded-md bg-white/70 px-3 py-2">
            <dt className="text-xs text-emerald-900">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-gray-900">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
