import { Link } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { CourseTable } from '../components/tracking/CourseTable'
import { GuidedDemo } from '../components/tracking/GuidedDemo'
import { ProgressChart } from '../components/tracking/ProgressChart'
import { StatCard } from '../components/tracking/StatCard'
import { Card, CardBody, CardHeader, ErrorState, LoadingState } from '../components/ui'
import { formatPercent, formatSimDate } from '../lib/format'
import { useCourseRows, useSummary } from '../lib/tracking'

export default function DashboardPage() {
  const summary = useSummary()
  const rows = useCourseRows()

  if (summary.isPending || rows.isPending) return <LoadingState message="Loading the forecast..." />
  if (summary.isError) return <ErrorState title="Could not load the dashboard" message={summary.error.message} onRetry={() => summary.refetch()} />
  if (rows.isError) return <ErrorState title="Could not load the courses" message={rows.error.message} onRetry={() => rows.refetch()} />

  const s = summary.data
  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={`Target against actual for every course, and the forecast for 31 Dec. Simulated date: ${formatSimDate(s.now)}.`}
      />
      <GuidedDemo simNow={s.now} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Courses at risk"
          value={`${s.at_risk} of ${s.courses}`}
          tone={s.by_risk.high > 0 ? 'danger' : s.at_risk > 0 ? 'warning' : undefined}
          hint={`${s.by_risk.high} high, ${s.by_risk.medium} medium`}
        />
        <StatCard
          label="Fleet completion"
          value={formatPercent(s.completion)}
          hint={`${s.attended} of ${s.target} completions. ${formatPercent(s.expected)} of the year's working days have passed.`}
        />
        <StatCard
          label="Open alerts"
          value={s.open_alerts}
          tone={s.open_alerts > 0 ? 'warning' : undefined}
          hint={<Link to="/alerts" className="text-indigo-600 hover:underline">See all alerts</Link>}
        />
      </div>
      <Card>
        <CardHeader title="Courses" description="Most urgent first. Click a course to see why." />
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
    </div>
  )
}
