import { Link } from 'react-router-dom'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import { topReason } from '../../lib/reasons'
import { useCourseDetail, type CourseRow } from '../../lib/tracking'
import { Card, CourseDot, ProgressRing, STATUSES, StatusPill, cn, courseAccent, statusForRisk } from '../ui'

/** Sparkline colours per status tone (Recharts needs real colours, not classes). */
const LINE: Record<string, string> = { ok: '#059669', watch: '#d97706', behind: '#dc2626', done: '#9ca3af', action: '#1d7a71', info: '#2563eb' }

/** One course at a glance: completed against target, its status, where it is likely to end up, and the main reason. */
export function CourseHealthCard({ row }: { row: CourseRow }) {
  const detail = useCourseDetail(row.course_id)
  const series = detail.data?.series ?? []
  const status = statusForRisk(row.risk_level)
  const tone = STATUSES[status].tone
  const early = row.risk_level === 'insufficient_data'
  const reason = topReason(row)
  return (
    <Card className={cn('border-l-4 transition-shadow hover:shadow-md', courseAccent(row.course_id).border)}>
      <Link
        to={`/courses/${row.course_id}`}
        className="flex h-full flex-col gap-3 rounded-xl p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
        aria-label={`${row.name}: ${STATUSES[status].label}. ${row.attended} of ${row.target} done.${reason ? ` ${reason}.` : ''}`}
      >
        <div className="flex items-start justify-between gap-2">
          <span className="flex items-center gap-2 text-body font-semibold text-gray-900">
            <CourseDot course={row.course_id} />
            {row.name}
          </span>
          <StatusPill status={status} size="sm" />
        </div>

        <div className="flex items-center gap-4">
          <ProgressRing value={row.attended} target={row.target} tone={tone} size={72} />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-small text-gray-600"><span className="font-semibold tabular-nums text-gray-900">{row.attended}</span> of {row.target} done</p>
            <p className="text-small text-gray-600">
              {early ? 'Expected by 31 Dec: too early to tell' : (
                <>Expected by 31 Dec: <span className="font-semibold tabular-nums text-gray-900">{Math.round(row.projected)}</span> of {row.target}</>
              )}
            </p>
            <div className="h-8" aria-hidden="true" data-testid="sparkline">
              {series.length > 1 && (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={series} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
                    <Line dataKey="pace" stroke="#d1d5db" strokeDasharray="3 3" dot={false} isAnimationActive={false} />
                    <Line dataKey="actual" stroke={LINE[tone]} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>

        {reason && <p className="border-t border-gray-100 pt-2 text-small text-gray-700">{reason}</p>}
      </Link>
    </Card>
  )
}
