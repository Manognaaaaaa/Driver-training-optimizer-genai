import { CourseHealthCard } from '../components/dashboard/CourseHealthCard'
import { NeedsAttention } from '../components/dashboard/NeedsAttention'
import { GreetingStrip } from '../components/home/GreetingStrip'
import { ThisWeek } from '../components/home/ThisWeek'
import { YearProgress } from '../components/home/YearProgress'
import { ErrorState, SkeletonCard } from '../components/ui'
import { UpdatedAt } from '../components/ui/UpdatedAt'
import { useAttention } from '../lib/attention'
import { RISK_ORDER } from '../lib/risk'
import { useCourseRows, useSummary } from '../lib/tracking'

/** Home: are we OK, and what do I need to do? Greeting and summary, what needs you, each course, the year, this week. */
export default function DashboardPage() {
  const summary = useSummary()
  const rows = useCourseRows()
  const attention = useAttention()

  if (summary.isError) return <ErrorState title="Could not load Home" message={summary.error.message} onRetry={() => summary.refetch()} />
  if (rows.isError) return <ErrorState title="Could not load the courses" message={rows.error.message} onRetry={() => rows.refetch()} />
  if (summary.isPending || rows.isPending) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading Home">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    )
  }

  const s = summary.data
  const waiting = { decide: attention.counts.decide, check: attention.counts.disruptions, stuck: attention.counts.stuck }
  // Most urgent first: behind, then watch, then on track.
  const courses = [...rows.data].sort((a, b) => RISK_ORDER.indexOf(a.risk_level) - RISK_ORDER.indexOf(b.risk_level))

  return (
    <div className="space-y-6">
      <GreetingStrip summary={s} waiting={waiting} waitingKnown={!attention.isPending && !attention.isError} />

      <NeedsAttention />

      <section aria-labelledby="course-health" className="space-y-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="course-health" className="text-section text-gray-900">How each course is doing</h2>
          <UpdatedAt at={rows.dataUpdatedAt} />
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((r) => <CourseHealthCard key={r.course_id} row={r} />)}
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2"><YearProgress summary={s} rows={rows.data} /></div>
        <ThisWeek now={s.now} />
      </div>
    </div>
  )
}
