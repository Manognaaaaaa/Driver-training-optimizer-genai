import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { DecisionPanel } from '../components/inbox/DecisionPanel'
import { PlannerPanel } from '../components/planner/PlannerPanel'
import { AlertFacts } from '../components/tracking/AlertFacts'
import { Card, CardBody, ErrorState, LoadingState } from '../components/ui'
import { useAlert } from '../lib/tracking'
import { followedByText, followsText } from '../lib/alertChain'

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
      {(a.details.follows || a.details.closed_as) && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {a.details.follows && (
            <p>
              {followsText(a)}.{' '}
              <Link to={`/alerts/${a.details.follows.alert_id}`} className="text-indigo-600 hover:underline">Open the earlier alert</Link>
              {' '}(chance of hitting the target was {Math.round(a.details.follows.p_hit_at_approval * 100)}% at approval, {Math.round(a.details.follows.p_hit_now * 100)}% two weeks or more later).
            </p>
          )}
          {followedByText(a) && (
            <p>
              {followedByText(a)}.{' '}
              {a.details.followed_by && <Link to={`/alerts/${a.details.followed_by}`} className="text-indigo-600 hover:underline">Open the new alert</Link>}
            </p>
          )}
        </div>
      )}
      <DecisionPanel alert={a} />
      <Card><CardBody><AlertFacts a={a} /></CardBody></Card>
      <PlannerPanel alert={a} />
    </div>
  )
}
