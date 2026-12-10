import { Link, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { flashClass, useChangedRows } from '../hooks/useChangedRows'
import { Card, ChanceMeter, CourseDot, EmptyState, ErrorState, SkeletonCard, StatusPill, cn, courseAccent, statusForAlert } from '../components/ui'
import { UpdatedAt } from '../components/ui/UpdatedAt'
import { followsText } from '../lib/alertChain'
import { ageText } from '../lib/inbox'
import { FILTERS, chanceNow, matches, nextStep, toFilter, type ProblemFilter } from '../lib/problems'
import { SHORTFALL_LABELS } from '../lib/risk'
import { useAlerts, type Alert } from '../lib/tracking'
import { W } from '../lib/wording'
import { usePrefetchProblem } from '../lib/prefetch'

/** Every problem is loaded at once (a handful a year) and filtered here, because the chips mix several statuses. */
const LIMIT = 100

/** Waiting first (options to choose before anything else), then the newest. */
const ORDER: Record<string, number> = { plans_ready: 0, no_valid_plans: 1, open: 2, rejected: 3, planning: 4, approved: 5, resolved: 6 }

export default function AlertsPage() {
  const [params, setParams] = useSearchParams()
  const filter = toFilter(params.get('show'))
  const { data, isPending, isError, error, refetch, dataUpdatedAt } = useAlerts({ limit: LIMIT })
  const flash = useChangedRows(data?.items, (a) => a.id, (a) => `${a.status}|${a.risk_level}|${a.updated_at}`)

  const all = data?.items ?? []
  const shown = all.filter((a) => matches(filter, a.status))
    .sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || b.id - a.id)
  const choose = (key: ProblemFilter) => {
    const next = new URLSearchParams(params)
    next.set('show', key)
    setParams(next, { replace: true })
  }

  return (
    <div className="space-y-6">
      <PageHeader title={W.problems} description="Courses that are falling behind. Open one to see the AI's options and choose one." />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Show">
        {FILTERS.map((f) => {
          const n = all.filter((a) => matches(f.key, a.status)).length
          const on = f.key === filter
          return (
            <button key={f.key} type="button" aria-pressed={on} onClick={() => choose(f.key)}
              className={cn('inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-small font-medium ring-1 ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
                on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50')}>
              {f.label}
              {data && <span className={cn('rounded-full px-1.5 text-xs tabular-nums', on ? 'bg-white/20' : 'bg-gray-100 text-gray-600')}>{n}</span>}
            </button>
          )
        })}
        <UpdatedAt at={dataUpdatedAt} className="ml-auto" />
      </div>

      {isPending ? (
        <div className="space-y-3"><SkeletonCard /><SkeletonCard /></div>
      ) : isError ? (
        <ErrorState title="Could not load problems" message={error.message} onRetry={() => refetch()} />
      ) : shown.length === 0 ? (
        <EmptyState
          title={filter === 'waiting' ? 'Nothing is waiting for you' : 'Nothing here'}
          message={filter === 'waiting'
            ? 'A course shows up here when it starts to fall behind. Move the demo date on in Demo controls to let the weekly check run.'
            : 'No problems match this filter.'}
        />
      ) : (
        <ul className="space-y-3" data-testid="problem-list">
          {shown.map((a) => <li key={a.id} className={flashClass(flash, a.id)}><ProblemCard a={a} /></li>)}
        </ul>
      )}
    </div>
  )
}

function ProblemCard({ a }: { a: Alert }) {
  const prefetch = usePrefetchProblem()
  const chance = chanceNow(a)
  const primary = a.status === 'plans_ready'
  const note = followsText(a)
  return (
    <Card className={cn('border-l-4', courseAccent(a.course_id).border)}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4">
        <div className="min-w-0 flex-1 basis-64 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <CourseDot course={a.course_id} />
            <Link to={`/action-needed/${a.id}`} onMouseEnter={() => prefetch(`/action-needed/${a.id}`)} onFocus={() => prefetch(`/action-needed/${a.id}`)} className="text-body font-semibold text-gray-900 hover:underline">{a.course_name}</Link>
            <StatusPill status={statusForAlert(a.status)} size="sm" />
          </div>
          <p className="text-small text-gray-700">
            {SHORTFALL_LABELS[a.shortfall_type]}
            {a.details.projected !== undefined && a.details.target !== undefined && (
              <> · Expected by 31 Dec: <span className="tabular-nums">{Math.round(a.details.projected)} of {a.details.target}</span></>
            )}
          </p>
          <p className="text-xs text-gray-500">
            {a.age_days <= 0 ? 'Opened today' : a.status === 'approved' || a.status === 'resolved' ? `Opened ${ageText(a.age_days)} ago` : `Open for ${ageText(a.age_days)}`}
            {note && <> · {note}</>}
          </p>
        </div>
        {chance !== null && <ChanceMeter after={chance} label="Chance to hit target" className="w-48 shrink-0" />}
        <Link to={`/action-needed/${a.id}`} onMouseEnter={() => prefetch(`/action-needed/${a.id}`)} onFocus={() => prefetch(`/action-needed/${a.id}`)}
          className={cn('w-full shrink-0 rounded-lg px-3.5 py-2 text-center text-small font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 sm:w-auto',
            primary ? 'bg-brand-600 text-white hover:bg-brand-700' : 'bg-white text-gray-800 ring-1 ring-inset ring-gray-300 hover:bg-gray-50')}>
          {nextStep(a.status)}
        </Link>
      </div>
    </Card>
  )
}
