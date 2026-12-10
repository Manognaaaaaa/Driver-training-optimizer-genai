import { BellRing, CalendarPlus, CircleCheck, History, MessageSquareWarning, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { weekFeed, useWeekRows, type FeedKind } from '../../lib/activity'
import { useAlerts } from '../../lib/tracking'
import { Card, CardHeader, ErrorState, Skeleton, cn } from '../ui'

const ICONS: Record<FeedKind, { icon: LucideIcon; className: string }> = {
  option: { icon: CircleCheck, className: 'bg-ok-soft text-ok' },
  report: { icon: MessageSquareWarning, className: 'bg-watch-soft text-watch' },
  reminders: { icon: BellRing, className: 'bg-info-soft text-info' },
  sessions: { icon: CalendarPlus, className: 'bg-brand-50 text-brand-700' },
}

/** What happened in the last 7 demo days: options chosen, problem reports applied, reminders sent, sessions added. */
export function ThisWeek({ now }: { now: string }) {
  const week = useWeekRows(now)
  const alerts = useAlerts({ limit: 50 })
  const courseByAlert = new Map((alerts.data?.items ?? []).map((a) => [a.id, a.course_name]))
  const feed = weekFeed(week.rows, courseByAlert, now)

  return (
    <Card role="region" aria-labelledby="this-week">
      <CardHeader
        icon={<History />}
        title={<span id="this-week">This week</span>}
        description="The last 7 days, newest first."
      />
      {week.isError ? (
        <div className="p-5"><ErrorState title="Could not load this week" message="Check that the server is running." onRetry={week.refetch} /></div>
      ) : week.isPending ? (
        <div className="space-y-3 p-5" aria-busy="true">
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      ) : feed.length === 0 ? (
        <p className="px-5 py-6 text-small text-gray-600">Nothing happened this week yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100" data-testid="week-feed">
          {feed.map((item) => {
            const { icon: Icon, className } = ICONS[item.kind]
            return (
              <li key={item.key} className="flex items-center gap-3 px-5 py-3">
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', className)} aria-hidden="true">
                  <Icon className="h-4 w-4" />
                </span>
                <p className="min-w-0 flex-1 text-small text-gray-800">{item.text}</p>
                <span className="shrink-0 text-xs text-gray-500">{item.ago}</span>
              </li>
            )
          })}
        </ul>
      )}
      <div className="border-t border-gray-100 px-5 py-3">
        <Link to="/activity" className="text-small font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">See all activity</Link>
      </div>
    </Card>
  )
}
