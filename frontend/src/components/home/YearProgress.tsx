import { TrendingUp } from 'lucide-react'
import { allCoursesRange } from '../../lib/home'
import type { CourseRow, Summary } from '../../lib/tracking'
import { ProgressChart } from '../tracking/ProgressChart'
import { Card, CardBody, CardHeader } from '../ui'

/** All courses together: completions so far against the pace needed, with today and where we are likely to end up. */
export function YearProgress({ summary, rows }: { summary: Summary; rows: CourseRow[] }) {
  const range = allCoursesRange(rows)
  const forecast = { attended: summary.attended, now: summary.now, ...range }
  return (
    <Card role="region" aria-labelledby="year-progress">
      <CardHeader
        icon={<TrendingUp />}
        title={<span id="year-progress">The year so far</span>}
        description={`${summary.attended} of ${summary.target} completions across all courses. Likely by 31 Dec: about ${Math.round(range.projected)}.`}
      />
      <CardBody className="space-y-2">
        <ProgressChart
          series={summary.series}
          target={summary.target}
          forecast={forecast}
          today={summary.now}
          names={{ band: 'Likely range', expected: 'Expected' }}
        />
        <p className="text-small text-gray-600">
          How to read it: the solid line is completions so far. The grey dashed line is the pace needed to meet every target by 31 Dec.
          The shaded area after today is where we are likely to end up.
        </p>
      </CardBody>
    </Card>
  )
}
