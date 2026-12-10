import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Armchair, CalendarDays, Gauge, UserCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { reasonIcon } from '../components/problem/reasonIcons'
import { SessionDrawer } from '../components/sessions/SessionDrawer'
import { SessionForm } from '../components/sessions/SessionForm'
import { ProgressChart } from '../components/tracking/ProgressChart'
import {
  Card, CardBody, CardHeader, ChanceMeter, CourseDot, ErrorState, FillBar, LoadingState, PageHeader, ProgressRing,
  STATUSES, StatusPill, cn, courseAccent, statusForAlert, statusForRisk,
} from '../components/ui'
import { apiGet } from '../lib/api'
import { courseSentence, usedOptions } from '../lib/courses'
import { formatDate, formatDateTime, formatPercent } from '../lib/format'
import { chanceNow, nextStep, problemSentence } from '../lib/problems'
import { shortReason, summaryReasons } from '../lib/reasons'
import type { Page, TrainingSession } from '../lib/resources'
import { useCourseDetail, type Alert, type CourseDetail } from '../lib/tracking'
import { W } from '../lib/wording'

const pct = formatPercent

function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-small">
      <span className="mt-0.5 text-gray-500 [&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{icon}</span>
      <span><span className="text-gray-600">{label}: </span><span className="text-gray-900">{children}</span></span>
    </div>
  )
}

export default function CourseDetailPage() {
  const id = Number(useParams().id)
  const { data: c, isPending, isError, error, refetch } = useCourseDetail(id)
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<TrainingSession | null>(null)

  if (isPending) return <LoadingState message="Loading the course..." />
  if (isError) return <ErrorState title="Could not load the course" message={error.message} onRetry={() => refetch()} />

  const status = statusForRisk(c.risk_level)
  const tone = STATUSES[status].tone
  const early = c.risk_level === 'insufficient_data'
  const reasons = summaryReasons(c.reasons)

  return (
    <div className="space-y-6">
      <div className={cn('border-l-4 pl-4', courseAccent(c.course_id).border)} data-testid="course-header">
        <PageHeader
          back={{ to: '/courses', label: 'All courses' }}
          title={c.name}
          description={courseSentence(c)}
          actions={<StatusPill status={status} />}
        />
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-5 p-5">
          <ProgressRing value={c.attended} target={c.target} tone={tone} size={104} caption={`${c.attended} of ${c.target} done`} />
          <div className="min-w-0 flex-1 basis-72 space-y-4">
            <p className="flex items-center gap-2 text-body text-gray-800">
              <Gauge className="h-5 w-5 shrink-0 text-gray-500" aria-hidden="true" />
              {early ? (
                <span>Expected by 31 Dec: too early to tell</span>
              ) : (
                <span>
                  Expected by 31 Dec: <span className="font-semibold tabular-nums">{Math.round(c.projected)}</span>
                  <span className="tabular-nums text-gray-600"> ({Math.round(c.low)} to {Math.round(c.high)})</span>
                </span>
              )}
            </p>
            {!early && <ChanceMeter after={c.p_hit} className="max-w-md" />}
            <div className="grid gap-2 sm:grid-cols-2">
              <Fact icon={<UserCheck />} label="Show-up">
                {formatPercent(c.show_up)} <span className="text-gray-500">({formatPercent(c.fleet_show_up)} across all courses)</span>
              </Fact>
              <Fact icon={<Armchair />} label="Seats left this year">
                {c.free_future} free of {c.booked_future + c.free_future} <span className="text-gray-500">({c.pool_left} drivers still to do it)</span>
              </Fact>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Completions over the year" description="Completed so far, the pace needed to meet the target, and the likely range to 31 Dec." />
        <CardBody>
          <ProgressChart
            series={c.series}
            target={c.target}
            today={c.now}
            forecast={early ? undefined : { attended: c.attended, projected: c.projected, low: c.low, high: c.high, now: c.now }}
          />
        </CardBody>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Why" />
          <CardBody>
            {reasons.length === 0 ? (
              <p className="text-small text-gray-600">Nothing stands out. The course is on track.</p>
            ) : (
              <ul className="space-y-2">
                {reasons.map((r, i) => {
                  const Icon = reasonIcon(r.code)
                  return (
                    <li key={i} className="flex items-start gap-2 rounded-lg bg-gray-50 px-3 py-2 text-small text-gray-800">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                      {shortReason(r)}
                    </li>
                  )
                })}
              </ul>
            )}
          </CardBody>
        </Card>
        <ProblemCard alert={c.alert} />
      </div>

      <UpcomingSessions c={c} onOpen={setOpenId} />

      <OptionsUsed courseId={c.course_id} />

      <SessionDrawer id={openId} onClose={() => setOpenId(null)} onEdit={(s) => setEditing(s)} />
      {editing && <SessionForm session={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function ProblemCard({ alert: a }: { alert: Alert | null }) {
  if (!a) {
    return (
      <Card>
        <CardHeader title={`Current ${W.problem.toLowerCase()}`} />
        <CardBody><p className="text-small text-gray-600">Nothing needs action on this course.</p></CardBody>
      </Card>
    )
  }
  const chance = chanceNow(a)
  const risk = a.details.latest?.risk_level ?? a.risk_level
  return (
    <Card data-testid="problem-card">
      <CardHeader title={`Current ${W.problem.toLowerCase()}`} actions={<StatusPill status={statusForAlert(a.status)} size="sm" />} />
      <CardBody className="space-y-4">
        <p className="text-body font-medium text-gray-900">{problemSentence({ ...a, risk_level: risk })}</p>
        {chance !== null && <ChanceMeter after={chance} label="Chance to hit the target today" />}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-small text-gray-500">Opened {formatDate(a.opened_at)}</span>
          <Link
            to={`/action-needed/${a.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-small font-medium text-white hover:bg-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
          >
            {nextStep(a.status)}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </CardBody>
    </Card>
  )
}

function UpcomingSessions({ c, onOpen }: { c: CourseDetail; onOpen: (id: number) => void }) {
  return (
    <Card>
      <CardHeader
        title="Upcoming sessions"
        description={`${c.future_sessions} scheduled from today. Click one to see who is booked.`}
        actions={
          <Link to={`/schedule?course=${c.course_id}`} className="inline-flex items-center gap-1 text-small font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">
            See all on the schedule
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
      />
      {c.upcoming.length === 0 ? (
        <CardBody><p className="text-small text-gray-600">No sessions are scheduled for the rest of the year.</p></CardBody>
      ) : (
        <ul className="divide-y divide-gray-100">
          {c.upcoming.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onOpen(s.id)}
                className="grid w-full items-center gap-x-4 gap-y-1 px-5 py-3 text-left hover:bg-gray-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600 sm:grid-cols-[minmax(10rem,1fr)_minmax(8rem,1fr)_minmax(6rem,1fr)_12rem]"
              >
                <span className="flex items-center gap-2 text-small font-medium text-gray-900">
                  <CalendarDays className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                  {formatDateTime(s.start)}
                </span>
                <span className="text-small text-gray-700">{s.trainer_name}</span>
                <span className="text-small text-gray-600">{s.room_name}</span>
                <FillBar booked={s.booked} capacity={s.capacity} status={s.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function OptionsUsed({ courseId }: { courseId: number }) {
  const q = useQuery({
    queryKey: ['alerts', 'list', { course_id: courseId, limit: 100 }],
    queryFn: ({ signal }) => apiGet<Page<Alert>>(`/api/alerts?course_id=${courseId}&limit=100`, signal),
  })
  const used = q.data ? usedOptions(q.data.items) : []
  return (
    <Card>
      <CardHeader title="Options used for this course" description="Each time someone chose an option to fix a problem here, and how the chance moved." />
      {q.isPending ? (
        <CardBody><p className="text-small text-gray-600">Loading...</p></CardBody>
      ) : q.isError ? (
        <CardBody><p className="text-small text-gray-600">Could not load the options used.</p></CardBody>
      ) : used.length === 0 ? (
        <CardBody><p className="text-small text-gray-600">No option has been used for this course yet.</p></CardBody>
      ) : (
        <ul className="divide-y divide-gray-100" data-testid="options-used">
          {used.map((u) => (
            <li key={u.alertId} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 text-small">
              <span className="w-28 shrink-0 text-gray-600">{formatDate(u.at)}</span>
              <span className="flex min-w-0 flex-1 items-center gap-2 font-medium text-gray-900">
                <CourseDot course={courseId} />
                {u.title}
              </span>
              <span className="tabular-nums text-gray-700" aria-label={`Chance went from ${pct(u.before)} to ${pct(u.after)}`}>
                {pct(u.before)} <span className="text-gray-400" aria-hidden="true">→</span> {pct(u.after)}
              </span>
              <Link to={`/action-needed/${u.alertId}`} className="font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900">Open the {W.problem.toLowerCase()}</Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
