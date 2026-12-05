import { PageHeader } from '../components/PageHeader'
import { CourseTable } from '../components/tracking/CourseTable'
import { Button, Card, CardBody, ErrorState, LoadingState, useToast } from '../components/ui'
import { errorText } from './master/shared'
import { useCourseRows, useRecompute } from '../lib/tracking'

export default function CoursesPage() {
  const rows = useCourseRows()
  const recompute = useRecompute()
  const toast = useToast()

  const run = () =>
    recompute.mutate(undefined, {
      onSuccess: () => toast.success('Forecasts and alerts are up to date.'),
      onError: (err) => toast.error(errorText(err)),
    })

  return (
    <div className="space-y-4">
      <PageHeader
        title="Courses"
        description="Progress, forecast and risk for each course. Forecasts refresh every simulated week; recompute to update them now."
        actions={<Button variant="secondary" onClick={run} disabled={recompute.isPending}>{recompute.isPending ? 'Recomputing...' : 'Recompute now'}</Button>}
      />
      {rows.isPending ? (
        <LoadingState message="Loading courses..." />
      ) : rows.isError ? (
        <ErrorState title="Could not load courses" message={rows.error.message} onRetry={() => rows.refetch()} />
      ) : (
        <Card>
          <CardBody className="p-0">
            <CourseTable rows={rows.data} />
          </CardBody>
        </Card>
      )}
      <p className="text-xs text-gray-500">To add or edit a course or its yearly target, use the Courses tab on the Master data page.</p>
    </div>
  )
}
