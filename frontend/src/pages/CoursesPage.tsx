import { LayoutGrid, List } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { CourseHealthCard } from '../components/dashboard/CourseHealthCard'
import { PageHeader } from '../components/PageHeader'
import { CourseTable } from '../components/tracking/CourseTable'
import { Button, Card, CardBody, ErrorState, LoadingState, cn, useToast } from '../components/ui'
import { errorText } from './master/shared'
import { byUrgency, toView, type CoursesView } from '../lib/courses'
import { useCourseRows, useRecompute } from '../lib/tracking'

const VIEWS: { key: CoursesView; label: string; icon: typeof LayoutGrid }[] = [
  { key: 'cards', label: 'Cards', icon: LayoutGrid },
  { key: 'table', label: 'Table', icon: List },
]

export default function CoursesPage() {
  const rows = useCourseRows()
  const recompute = useRecompute()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const view = toView(params.get('view'))

  const setView = (next: CoursesView) => {
    const p = new URLSearchParams(params)
    if (next === 'table') p.set('view', 'table')
    else p.delete('view')
    setParams(p, { replace: true })
  }

  const run = () =>
    recompute.mutate(undefined, {
      onSuccess: () => toast.success('Every course is up to date.'),
      onError: (err) => toast.error(errorText(err)),
    })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Courses"
        description="How every course is doing against its yearly target, most urgent first. Open a course to see its progress; numbers refresh each demo week, or press Update now."
        actions={<Button variant="secondary" onClick={run} loading={recompute.isPending}>{recompute.isPending ? 'Updating...' : 'Update now'}</Button>}
      />
      <div className="inline-flex rounded-lg bg-gray-100 p-1" role="group" aria-label="Show courses as">
        {VIEWS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => setView(key)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-small font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-600',
              view === key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {rows.isPending ? (
        <LoadingState message="Loading courses..." />
      ) : rows.isError ? (
        <ErrorState title="Could not load courses" message={rows.error.message} onRetry={() => rows.refetch()} />
      ) : view === 'table' ? (
        <Card>
          <CardBody className="p-0">
            <CourseTable rows={rows.data} />
          </CardBody>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="course-cards">
          {byUrgency(rows.data).map((r) => <CourseHealthCard key={r.course_id} row={r} />)}
        </div>
      )}
      <p className="text-xs text-gray-600">To add or edit a course or its yearly target, use the Courses tab on People and rooms.</p>
    </div>
  )
}
