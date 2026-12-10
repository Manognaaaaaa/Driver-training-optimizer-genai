import { Link } from 'react-router-dom'
import { Line, LineChart, ResponsiveContainer } from 'recharts'
import { formatPercent } from '../../lib/format'
import { hitChance } from '../../lib/risk'
import { useCourseDetail, type CourseRow } from '../../lib/tracking'
import { Card, cn } from '../ui'
import { RiskBadge } from '../tracking/Badges'

const LINE = { high: '#dc2626', medium: '#d97706', low: '#4f46e5', achieved: '#059669', insufficient_data: '#6b7280' }

/** One course at a glance: risk, progress, forecast and a mini chart of completions against the pace. */
export function CourseHealthCard({ row }: { row: CourseRow }) {
  const detail = useCourseDetail(row.course_id)
  const series = detail.data?.series ?? []
  return (
    <Card className="transition-shadow hover:shadow-md">
      <Link to={`/courses/${row.course_id}`}
        className="flex h-full flex-col gap-2 rounded-lg p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        aria-label={`${row.name}: ${row.attended} of ${row.target} completed, ${hitChance(row.p_hit).toLowerCase()} to hit the target`}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-sm font-semibold text-gray-900">{row.name}</span>
          <RiskBadge level={row.risk_level} />
        </div>
        <div className="h-12" aria-hidden="true">
          {series.length > 1 && (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series} margin={{ top: 4, right: 2, bottom: 2, left: 2 }}>
                <Line dataKey="pace" stroke="#9ca3af" strokeDasharray="3 3" dot={false} isAnimationActive={false} />
                <Line dataKey="actual" stroke={LINE[row.risk_level]} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
        <dl className="grid grid-cols-3 gap-2 text-right">
          <Stat label="Done" value={`${row.attended} / ${row.target}`} />
          <Stat label="Expected" value={String(Math.round(row.projected))} />
          <Stat label="Chance" value={formatPercent(row.p_hit)} tone={row.risk_level} />
        </dl>
      </Link>
    </Card>
  )
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: CourseRow['risk_level'] }) {
  return (
    <div>
      <dt className="text-xs text-gray-600">{label}</dt>
      <dd className={cn('text-sm font-semibold tabular-nums text-gray-900', tone === 'high' && 'text-red-700', tone === 'medium' && 'text-amber-700')}>{value}</dd>
    </div>
  )
}
