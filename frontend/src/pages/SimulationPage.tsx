import { useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
} from '../components/ui'
import { ApiError } from '../lib/api'
import { formatNumber, formatPercent, formatSimDate } from '../lib/format'
import { useAdvance, useReset, useSimProgress, useSimState, type AdvanceResult, type CourseProgress } from '../lib/sim'

const STEPS = [
  { days: 1, label: 'Next day' },
  { days: 7, label: 'Next week' },
  { days: 28, label: 'Next 4 weeks' },
]

export default function SimulationPage() {
  const state = useSimState()

  return (
    <div className="space-y-6">
      <PageHeader
        title="Simulation"
        description="Move the simulated clock through the year. Each day, sessions finish, drivers attend or miss them, and new bookings are made on Saturdays."
      />
      {state.isPending ? (
        <LoadingState message="Loading the simulation..." />
      ) : state.isError ? (
        state.error instanceof ApiError && state.error.code === 'sim_not_seeded' ? (
          <NotSeeded />
        ) : (
          <ErrorState title="Could not load the simulation" message={state.error.message} onRetry={() => state.refetch()} />
        )
      ) : (
        <>
          <ClockCard now={state.data.now} dayOfYear={state.data.day_of_year} seed={state.data.seed} />
          <ProgressCard />
        </>
      )}
    </div>
  )
}

function NotSeeded() {
  const reset = useReset()
  return (
    <EmptyState
      title="The simulation has not been set up yet"
      message="Create the starting data for 1 January. This takes a few seconds."
      action={
        <Button onClick={() => reset.mutate(undefined)} disabled={reset.isPending}>
          {reset.isPending ? 'Setting up...' : 'Set up the simulation'}
        </Button>
      }
    />
  )
}

function ClockCard({ now, dayOfYear, seed }: { now: string; dayOfYear: number; seed: number }) {
  const advance = useAdvance()
  const reset = useReset()
  const [confirming, setConfirming] = useState(false)
  const busy = advance.isPending || reset.isPending
  const error = advance.error ?? reset.error

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wide text-gray-500">Simulated date</div>
            <div className="text-2xl font-semibold text-gray-900" data-testid="sim-page-date">
              {formatSimDate(now)}
            </div>
            <div className="text-sm text-gray-500">
              Day {dayOfYear} of the year, data set {seed}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {STEPS.map((s) => (
              <Button key={s.days} onClick={() => advance.mutate(s.days)} disabled={busy}>
                {s.label}
              </Button>
            ))}
            {!confirming && (
              <Button variant="secondary" onClick={() => setConfirming(true)} disabled={busy}>
                Reset
              </Button>
            )}
          </div>
        </div>

        {confirming && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
            <p className="text-sm text-red-800">
              Go back to 1 January with fresh data? All progress, bookings and absences since then are removed.
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => reset.mutate(seed, { onSettled: () => setConfirming(false) })}
              >
                Yes, reset
              </Button>
            </div>
          </div>
        )}

        {busy && <p className="text-sm text-gray-500" role="status">Simulating...</p>}
        {error && <ErrorState title="That did not work" message={error.message} />}
        {advance.data && !busy && <LastRun result={advance.data} />}
      </CardBody>
    </Card>
  )
}

function LastRun({ result }: { result: AdvanceResult }) {
  const items = [
    ['Sessions finished', result.sessions_completed],
    ['Attended', result.attended],
    ['Missed', result.no_shows],
    ['New bookings', result.bookings],
    ['Driver absences', result.absences],
    ['Disruptions', result.disruptions],
  ] as const
  return (
    <div>
      <div className="mb-2 text-xs uppercase tracking-wide text-gray-500">Last step</div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {items.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-gray-200 px-3 py-2">
            <div className="text-xs text-gray-500">{label}</div>
            <div className="text-lg font-semibold tabular-nums text-gray-900">{formatNumber(value)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ProgressCard() {
  const { data, isPending, isError, error, refetch } = useSimProgress()
  return (
    <Card>
      <CardHeader
        title="Progress against yearly targets"
        description="Completed means the driver attended. The grey line shows where a course would be if completions were spread evenly over the year."
      />
      <CardBody>
        {isPending ? (
          <LoadingState message="Loading progress..." />
        ) : isError ? (
          <ErrorState title="Could not load progress" message={error.message} onRetry={() => refetch()} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Course</TH>
                <TH className="text-right">Target</TH>
                <TH className="text-right">Completed</TH>
                <TH className="text-right">Booked ahead</TH>
                <TH className="w-1/3">Progress</TH>
              </tr>
            </THead>
            <TBody>
              {data.map((p) => (
                <ProgressRow key={p.course_code} p={p} />
              ))}
            </TBody>
          </Table>
        )}
      </CardBody>
    </Card>
  )
}

function ProgressRow({ p }: { p: CourseProgress }) {
  const behind = p.completion < p.expected - 0.05
  return (
    <TR>
      <TD className="font-medium">{p.course_name}</TD>
      <TD className="text-right tabular-nums">{formatNumber(p.target)}</TD>
      <TD className="text-right tabular-nums">{formatNumber(p.attended)}</TD>
      <TD className="text-right tabular-nums">{formatNumber(p.booked_upcoming)}</TD>
      <TD>
        <div className="flex items-center gap-3">
          <div
            className="relative h-2.5 flex-1 rounded-full bg-gray-100"
            role="progressbar"
            aria-label={`${p.course_name} progress`}
            aria-valuenow={Math.round(p.completion * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={cn('h-full rounded-full', behind ? 'bg-amber-500' : 'bg-indigo-600')}
              style={{ width: `${Math.min(p.completion, 1) * 100}%` }}
            />
            <div
              className="absolute -top-1 h-4.5 w-0.5 bg-gray-400"
              style={{ left: `${Math.min(p.expected, 1) * 100}%` }}
              title={`Expected by now: ${formatPercent(p.expected)}`}
            />
          </div>
          <span className="w-10 text-right text-xs tabular-nums text-gray-600">{formatPercent(p.completion)}</span>
        </div>
      </TD>
    </TR>
  )
}
