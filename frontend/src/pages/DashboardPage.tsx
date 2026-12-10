import { Link } from 'react-router-dom'
import { CourseHealthCard } from '../components/dashboard/CourseHealthCard'
import { NeedsAttention } from '../components/dashboard/NeedsAttention'
import { PageHeader } from '../components/PageHeader'
import { CourseTable } from '../components/tracking/CourseTable'
import { GuidedDemo } from '../components/tracking/GuidedDemo'
import { ProgressChart } from '../components/tracking/ProgressChart'
import { StatCard } from '../components/tracking/StatCard'
import { Card, CardBody, CardHeader, ErrorState, LoadingState } from '../components/ui'
import { UpdatedAt } from '../components/ui/UpdatedAt'
import { formatPercent } from '../lib/format'
import { useCourseRows, useSummary } from '../lib/tracking'
import { W } from '../lib/wording'

export default function DashboardPage() {
  const summary = useSummary()
  const rows = useCourseRows()

  if (summary.isPending || rows.isPending) return <LoadingState message="Loading your courses..." />
  if (summary.isError) return <ErrorState title="Could not load Home" message={summary.error.message} onRetry={() => summary.refetch()} />
  if (rows.isError) return <ErrorState title="Could not load the courses" message={rows.error.message} onRetry={() => rows.refetch()} />

  const s = summary.data
  return (
    <div className="space-y-6">
      <PageHeader title={W.home} description="What needs you today, then how every course is doing against its yearly target. Start with the first item in the list." />

      <NeedsAttention />

      <section aria-labelledby="course-health" className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="course-health" className="text-base font-semibold text-gray-900">Course health</h2>
          <UpdatedAt at={rows.dataUpdatedAt} />
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.data.map((r) => <CourseHealthCard key={r.course_id} row={r} />)}
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Courses behind or to watch"
          value={`${s.at_risk} of ${s.courses}`}
          tone={s.by_risk.high > 0 ? 'danger' : s.at_risk > 0 ? 'warning' : undefined}
          hint={`${s.by_risk.high} behind, ${s.by_risk.medium} to watch`}
        />
        <StatCard
          label="All courses together"
          value={formatPercent(s.completion)}
          hint={`${s.attended} of ${s.target} completions. ${formatPercent(s.expected)} of the year's working days have passed.`}
        />
        <StatCard
          label={W.problems}
          value={s.open_alerts}
          tone={s.open_alerts > 0 ? 'warning' : undefined}
          hint={<Link to="/action-needed" className="text-indigo-700 hover:underline">See them all</Link>}
        />
      </div>

      <Card>
        <CardHeader title="All courses" description="Most urgent first. Click a course to see why." />
        <CardBody className="p-0">
          <CourseTable rows={rows.data} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="All courses together" description="Completions so far against the pace needed to meet every target by 31 Dec." />
        <CardBody>
          <ProgressChart series={s.series} target={s.target} />
        </CardBody>
      </Card>
      <GuidedDemo simNow={s.now} />
    </div>
  )
}
