import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { AlertStepper } from '../components/inbox/AlertStepper'
import { DecisionPanel } from '../components/inbox/DecisionPanel'
import { PlannerPanel } from '../components/planner/PlannerPanel'
import { AlertFacts } from '../components/tracking/AlertFacts'
import { Card, CardBody, CardHeader, ErrorState, LoadingState } from '../components/ui'
import { useAlert } from '../lib/tracking'
import { followedByText, followsText } from '../lib/alertChain'

export default function AlertDetailPage() {
  const id = Number(useParams().id)
  const { data: a, isPending, isError, error, refetch } = useAlert(Number.isFinite(id) ? id : null)

  if (isPending) return <LoadingState message="Loading the alert..." />
  if (isError) return <ErrorState title="Could not load the alert" message={error.message} onRetry={() => refetch()} />

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/action-needed', label: 'All alerts' }}
        title={`${a.course_name} alert`}
        actions={<Link to={`/courses/${a.course_id}`} className="text-sm font-medium text-indigo-700 hover:underline">Open the course</Link>}
      />
      <AlertStepper alert={a} />
      {(a.details.follows || a.details.closed_as) && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {a.details.follows && (
            <p>
              {followsText(a)}.{' '}
              <Link to={`/action-needed/${a.details.follows.alert_id}`} className="text-indigo-700 hover:underline">Open the earlier alert</Link>
              {' '}(chance of hitting the target was {Math.round(a.details.follows.p_hit_at_approval * 100)}% at approval, {Math.round(a.details.follows.p_hit_now * 100)}% two weeks or more later).
            </p>
          )}
          {followedByText(a) && (
            <p>
              {followedByText(a)}.{' '}
              {a.details.followed_by && <Link to={`/action-needed/${a.details.followed_by}`} className="text-indigo-700 hover:underline">Open the new alert</Link>}
            </p>
          )}
        </div>
      )}
      <DecisionPanel alert={a} />
      <PlannerPanel alert={a} />
      <Card>
        <CardHeader title="About this alert" description="The forecast numbers and the reasons the course is behind." />
        <CardBody><AlertFacts a={a} /></CardBody>
      </Card>
    </div>
  )
}
