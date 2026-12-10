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
      onSuccess: () => toast.success('Every course is up to date.'),
      onError: (err) => toast.error(errorText(err)),
    })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Courses"
        description="How every course is doing against its yearly target. Open a course to see its progress; numbers refresh each demo week, or press Update now."
        actions={<Button variant="secondary" onClick={run} loading={recompute.isPending}>{recompute.isPending ? 'Updating...' : 'Update now'}</Button>}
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
      <p className="text-xs text-gray-500">To add or edit a course or its yearly target, use the Courses tab on People and rooms.</p>
    </div>
  )
}
