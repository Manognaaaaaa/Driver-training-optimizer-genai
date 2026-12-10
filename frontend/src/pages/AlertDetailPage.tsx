import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { AlertStepper } from '../components/inbox/AlertStepper'
import { DecisionPanel } from '../components/inbox/DecisionPanel'
import { PlannerPanel } from '../components/planner/PlannerPanel'
import { AlertFacts } from '../components/tracking/AlertFacts'
import { Card, CardBody, CardHeader, ErrorState, LoadingState } from '../components/ui'
import { useAlert } from '../lib/tracking'
import { W } from '../lib/wording'
import { followedByText, followsText } from '../lib/alertChain'

export default function AlertDetailPage() {
  const id = Number(useParams().id)
  const { data: a, isPending, isError, error, refetch } = useAlert(Number.isFinite(id) ? id : null)

  if (isPending) return <LoadingState message="Loading the problem..." />
  if (isError) return <ErrorState title="Could not load the problem" message={error.message} onRetry={() => refetch()} />

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/action-needed', label: `Back to ${W.problems}` }}
        title={`${a.course_name}: falling behind`}
        description="Here is why this course is behind and the AI's options to catch up. Compare them and choose one."
        actions={<Link to={`/courses/${a.course_id}`} className="text-sm font-medium text-indigo-700 hover:underline">Open the course</Link>}
      />
      <AlertStepper alert={a} />
      {(a.details.follows || a.details.closed_as) && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {a.details.follows && (
            <p>
              {followsText(a)}.{' '}
              <Link to={`/action-needed/${a.details.follows.alert_id}`} className="text-indigo-700 hover:underline">Open the earlier problem</Link>
              {' '}(chance of hitting the target was {Math.round(a.details.follows.p_hit_at_approval * 100)}% at approval, {Math.round(a.details.follows.p_hit_now * 100)}% two weeks or more later).
            </p>
          )}
          {followedByText(a) && (
            <p>
              {followedByText(a)}.{' '}
              {a.details.followed_by && <Link to={`/action-needed/${a.details.followed_by}`} className="text-indigo-700 hover:underline">Open the new problem</Link>}
            </p>
          )}
        </div>
      )}
      <DecisionPanel alert={a} />
      <PlannerPanel alert={a} />
      <Card>
        <CardHeader title="About this problem" description="The numbers so far, what we expect by 31 Dec, and why the course is behind." />
        <CardBody><AlertFacts a={a} /></CardBody>
      </Card>
    </div>
  )
}
