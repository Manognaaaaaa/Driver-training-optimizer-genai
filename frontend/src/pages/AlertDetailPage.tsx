import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { DecisionPanel } from '../components/inbox/DecisionPanel'
import { PlannerPanel } from '../components/planner/PlannerPanel'
import { AlertFacts } from '../components/tracking/AlertFacts'
import { Card, CardBody, ErrorState, LoadingState } from '../components/ui'
import { useAlert } from '../lib/tracking'

export default function AlertDetailPage() {
  const id = Number(useParams().id)
  const { data: a, isPending, isError, error, refetch } = useAlert(Number.isFinite(id) ? id : null)

  if (isPending) return <LoadingState message="Loading the alert..." />
  if (isError) return <ErrorState title="Could not load the alert" message={error.message} onRetry={() => refetch()} />

  return (
    <div className="space-y-6">
      <div className="text-sm"><Link to="/alerts" className="text-indigo-600 hover:underline">All alerts</Link></div>
      <PageHeader
        title={`${a.course_name} alert`}
        actions={<Link to={`/courses/${a.course_id}`} className="text-sm text-indigo-600 hover:underline">Open the course</Link>}
      />
      <DecisionPanel alert={a} />
      <Card><CardBody><AlertFacts a={a} /></CardBody></Card>
      <PlannerPanel alert={a} />
    </div>
  )
}
