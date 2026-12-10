import {
  BellRing, CalendarCheck, CalendarPlus, CalendarSync, CircleCheck, Clock, Cog, Lightbulb, ListChecks,
  MessageSquareWarning, RotateCcw, Sparkles, TriangleAlert, UserPlus, UserRound, UserX, type LucideIcon,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { WHO_LABEL, type IconKind, type TimelineDay, type Who } from '../../lib/activityTimeline'
import { cn } from '../ui'

const ICON: Record<IconKind, { icon: LucideIcon; className: string }> = {
  problem: { icon: TriangleAlert, className: 'bg-watch-soft text-watch' },
  ideas: { icon: Lightbulb, className: 'bg-violet-50 text-violet-700' },
  options: { icon: ListChecks, className: 'bg-info-soft text-info' },
  chosen: { icon: CircleCheck, className: 'bg-ok-soft text-ok' },
  report: { icon: MessageSquareWarning, className: 'bg-watch-soft text-watch' },
  session: { icon: CalendarPlus, className: 'bg-brand-50 text-brand-700' },
  finished: { icon: CalendarCheck, className: 'bg-brand-50 text-brand-700' },
  booking: { icon: UserPlus, className: 'bg-brand-50 text-brand-700' },
  away: { icon: UserX, className: 'bg-gray-100 text-gray-600' },
  reminder: { icon: BellRing, className: 'bg-info-soft text-info' },
  clock: { icon: Clock, className: 'bg-gray-100 text-gray-600' },
  calendar: { icon: CalendarSync, className: 'bg-info-soft text-info' },
  start: { icon: RotateCcw, className: 'bg-gray-100 text-gray-600' },
  other: { icon: Cog, className: 'bg-gray-100 text-gray-600' },
}

const WHO_ICON: Record<Who, LucideIcon> = { you: UserRound, ai: Sparkles, app: Cog, clock: Clock }
const WHO_TONE: Record<Who, string> = {
  you: 'bg-brand-50 text-brand-700', ai: 'bg-violet-50 text-violet-700', app: 'bg-gray-100 text-gray-700', clock: 'bg-gray-100 text-gray-600',
}

/** Activity as days of plain sentences, newest first. */
export function ActivityTimeline({ days, onRun }: { days: TimelineDay[]; onRun: (runId: number) => void }) {
  return (
    <div className="space-y-6" data-testid="activity-timeline">
      {days.map((d) => (
        <section key={d.day || 'none'} aria-label={d.label}>
          <h3 className="sticky top-0 z-10 mb-2 bg-canvas/95 py-1 text-small font-semibold text-gray-700">{d.label}</h3>
          <ul className="divide-y divide-gray-100 rounded-xl bg-white shadow-card ring-1 ring-gray-900/5">
            {d.entries.map((e) => {
              const { icon: Icon, className } = ICON[e.icon]
              const WhoIcon = WHO_ICON[e.who]
              return (
                <li key={e.key} className="flex items-start gap-3 px-4 py-3">
                  <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', className)} aria-hidden="true">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-small text-gray-900">{e.text}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
                      <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium', WHO_TONE[e.who])}>
                        <WhoIcon className="h-3 w-3" aria-hidden="true" />{WHO_LABEL[e.who]}
                      </span>
                      {e.time && <span>{e.time}</span>}
                      {e.runId !== null ? (
                        <button type="button" className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900" onClick={() => onRun(e.runId!)}>
                          See how the AI made these
                        </button>
                      ) : e.link && (
                        <Link className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900" to={e.link.to}>{e.link.label}</Link>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
