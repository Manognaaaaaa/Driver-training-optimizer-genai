import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ApprovalBanner } from '../components/inbox/ApprovalBanner'
import { DecisionPanel } from '../components/inbox/DecisionPanel'
import { PlannerPanel } from '../components/planner/PlannerPanel'
import { OutOfDate } from '../components/problem/OutOfDate'
import { ProblemSummary } from '../components/problem/ProblemSummary'
import { Callout, Card, ErrorState, PageHeader, SkeletonCard, StepBar } from '../components/ui'
import { followedByText, followsText } from '../lib/alertChain'
import { PROBLEM_STEPS, problemStep } from '../lib/alertSteps'
import { useAlertPlans } from '../lib/inbox'
import { useAlert } from '../lib/tracking'
import { W } from '../lib/wording'
import { formatPercent } from '../lib/format'

/** The Problem page: where it stands, why, the AI's options, and the choice. */
export default function AlertDetailPage() {
  const id = Number(useParams().id)
  const { data: a, isPending, isError, error, refetch } = useAlert(Number.isFinite(id) ? id : null)
  // Bumped by "Make new options" anywhere on the page; the planner panel asks for confirmation and starts.
  const [newRequest, setNewRequest] = useState(0)
  const plans = useAlertPlans(id, Number.isFinite(id))

  if (isPending) return <div className="space-y-6" aria-busy="true" aria-label="Loading the problem"><SkeletonCard /><SkeletonCard /></div>
  if (isError) return <ErrorState title="Could not load the problem" message={error.message} onRetry={() => refetch()} />

  const step = problemStep(a)
  const follows = followsText(a)
  const followedBy = followedByText(a)
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/action-needed', label: `Back to ${W.problems}` }}
        title={a.course_name}
        description={step.current === 4
          ? 'Why this course was behind, and what was done about it.'
          : "Why this course is behind, and the AI's options to catch up. Nothing changes until you choose."}
        actions={<Link to={`/courses/${a.course_id}`} className="text-small font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">Open the course</Link>}
      />

      <Card>
        <nav aria-label="Where this problem is" className="space-y-3 px-5 py-4">
          <StepBar steps={PROBLEM_STEPS.map((label) => ({ label }))} current={step.current} className="max-sm:hidden" />
          <p className="text-small font-semibold text-gray-900 sm:hidden">
            Step {step.current} of {PROBLEM_STEPS.length}: {PROBLEM_STEPS[Math.min(step.current, PROBLEM_STEPS.length) - 1]}
          </p>
          <p className="text-small text-gray-700" data-testid="step-hint">{step.hint}</p>
        </nav>
      </Card>

      {plans.data?.approved && <ApprovalBanner approved={plans.data.approved} />}

      {(follows || followedBy) && (
        <Callout tone="info" title={follows ? `${follows}.` : `${followedBy}.`}>
          {a.details.follows && (
            <>
              The chance of hitting the target was {formatPercent(a.details.follows.p_hit_at_approval)} when the earlier option was chosen,
              and {formatPercent(a.details.follows.p_hit_now)} two weeks or more later.{' '}
              <Link to={`/action-needed/${a.details.follows.alert_id}`} className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">Open the earlier problem</Link>
            </>
          )}
          {a.details.followed_by && (
            <Link to={`/action-needed/${a.details.followed_by}`} className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">Open the new problem</Link>
          )}
        </Callout>
      )}

      <ProblemSummary a={a} />
      <OutOfDate alert={a} onMakeNew={() => setNewRequest((n) => n + 1)} />
      <DecisionPanel alert={a} />
      <PlannerPanel alert={a} newRequest={newRequest} />
    </div>
  )
}
