import { useEffect, useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Badge,
  EmptyState,
  ErrorState,
  LoadingState,
  Select,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
  useToast,
} from '../components/ui'
import { ApiError } from '../lib/api'
import { ACTION_LABELS, AUTOPLAY_SPEEDS, dryRunReason, outboxStatusText, useOutbox, useSyncNow } from '../lib/calendarSync'
import { formatDateTime, formatNumber, formatPercent, formatSimDate } from '../lib/format'
import { useAdvance, useReset, useSimProgress, useSimState, type AdvanceResult, type CourseProgress } from '../lib/sim'
import { W } from '../lib/wording'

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
        title={W.demo}
        description="Move the demo date forward to watch the year unfold. Each day sessions finish and drivers turn up or not; new bookings are made on Saturdays."
      />
      {state.isPending ? (
        <LoadingState message="Loading the demo..." />
      ) : state.isError ? (
        state.error instanceof ApiError && state.error.code === 'sim_not_seeded' ? (
          <NotSeeded />
        ) : (
          <ErrorState title="Could not load the demo" message={state.error.message} onRetry={() => state.refetch()} />
        )
      ) : (
        <>
          <ClockCard now={state.data.now} dayOfYear={state.data.day_of_year} seed={state.data.seed} />
          <ProgressCard />
          <CalendarSyncCard />
        </>
      )}
    </div>
  )
}

function NotSeeded() {
  const reset = useReset()
  return (
    <EmptyState
      title="The demo has not been set up yet"
      message="Create the starting data for 1 January. This takes a few seconds."
      action={
        <Button onClick={() => reset.mutate(undefined)} loading={reset.isPending}>
          {reset.isPending ? 'Setting up...' : 'Set up the demo'}
        </Button>
      }
    />
  )
}

function ClockCard({ now, dayOfYear, seed }: { now: string; dayOfYear: number; seed: number }) {
  const advance = useAdvance()
  const reset = useReset()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const [playRequested, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<number>(3)
  const busy = advance.isPending || reset.isPending
  const error = advance.error ?? reset.error
  const yearOver = now.slice(5, 10) === '12-31'
  const playing = playRequested && !yearOver

  // Autoplay: one day every `speed` seconds. The next tick is only set once the last advance has finished,
  // so ticks never pile up. A failed advance (for example while plans are being made) or the year's end
  // stops it; leaving the page stops it too.
  useEffect(() => {
    if (!playing || busy) return
    const t = window.setTimeout(() => advance.mutate(1, { onError: () => setPlaying(false) }), speed * 1000)
    return () => window.clearTimeout(t)
  }, [playing, busy, speed, now, advance])

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs uppercase tracking-wide text-gray-500">Today (demo date)</div>
            <div className="text-2xl font-semibold text-gray-900" data-testid="sim-page-date">
              {formatSimDate(now)}
            </div>
            <div className="text-sm text-gray-500">
              Day {dayOfYear} of the year, data set {seed}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant={playing ? 'danger' : 'primary'} onClick={() => setPlaying((p) => !p)}
              disabled={!playing && (busy || yearOver)} aria-pressed={playing}>
              {playing ? 'Pause' : 'Play'}
            </Button>
            <Select className="w-44" aria-label="Autoplay speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {AUTOPLAY_SPEEDS.map((n) => <option key={n} value={n}>1 day every {n} s</option>)}
            </Select>
            {STEPS.map((s) => (
              <Button key={s.days} variant="secondary" onClick={() => advance.mutate(s.days, {
                  onSuccess: (r) => toast.success(`Moved to ${formatSimDate(r.state.now)}: ${r.sessions_completed} session${r.sessions_completed === 1 ? '' : 's'} took place.`),
                })} disabled={busy || playing}
                loading={advance.isPending && advance.variables === s.days}>
                {s.label}
              </Button>
            ))}
            {!confirming && (
              <Button variant="ghost" className="ml-4 text-red-700 hover:bg-red-50" onClick={() => setConfirming(true)} disabled={busy || playing}>
                Reset…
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
                loading={reset.isPending}
                disabled={busy}
                onClick={() => reset.mutate(seed, {
                  onSettled: () => setConfirming(false),
                  onSuccess: () => toast.success('Back to 1 January with fresh data.'),
                })}
              >
                Yes, reset
              </Button>
            </div>
          </div>
        )}

        {playing && (
          <p className="text-sm text-indigo-700" role="status">
            Playing: one day every {speed} {speed === 1 ? 'second' : 'seconds'}. Other open pages update by themselves.
          </p>
        )}
        {busy && !playing && <p className="text-sm text-gray-500" role="status">Moving the demo date on...</p>}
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
    ['Problem reports', result.disruptions],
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
                <TH numeric>Target</TH>
                <TH numeric>Completed</TH>
                <TH numeric>Booked ahead</TH>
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
      <TD numeric>{formatNumber(p.target)}</TD>
      <TD numeric>{formatNumber(p.attended)}</TD>
      <TD numeric>{formatNumber(p.booked_upcoming)}</TD>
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

function CalendarSyncCard() {
  const outbox = useOutbox()
  const sync = useSyncNow()
  const toast = useToast()
  const data = outbox.data
  return (
    <Card>
      <CardHeader
        title="Google Calendar"
        description={
          data?.mode === 'live'
            ? 'Sessions added or changed by approved plans and manual edits are sent to the shared Google Calendar.'
            : `Dry run: changes are logged here but not sent to Google${data?.reason ? `: ${dryRunReason(data.reason)}` : ''}.`
        }
        actions={
          <Button size="sm" variant="secondary" loading={sync.isPending} onClick={() => sync.mutate(undefined, {
            onSuccess: (r) => r.failed > 0
              ? toast.error(`${r.failed} change${r.failed === 1 ? '' : 's'} could not be sent. They will be tried again.`)
              : toast.success(r.mode === 'live' ? `Sent ${r.done} change${r.done === 1 ? '' : 's'} to Google Calendar.` : 'Checked the queue (dry run, nothing sent to Google).'),
            onError: (e) => toast.error(e.message),
          })}>
            {sync.isPending ? 'Sending...' : 'Sync now'}
          </Button>
        }
      />
      <CardBody className="space-y-3">
        {outbox.isPending ? (
          <LoadingState message="Loading the calendar queue..." />
        ) : outbox.isError ? (
          <ErrorState title="Could not load the calendar queue" message={outbox.error.message} onRetry={() => outbox.refetch()} />
        ) : (
          <>
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge tone={data!.mode === 'live' ? 'success' : 'neutral'}>{data!.mode === 'live' ? 'Live' : 'Dry run'}</Badge>
              <Badge>{data!.counts.pending} waiting</Badge>
              <Badge tone="success">{data!.counts.done} done</Badge>
              {data!.counts.failed > 0 && <Badge tone="danger">{data!.counts.failed} failed</Badge>}
            </div>
            {data!.items.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing queued yet. Approving a plan or editing a session adds changes here.</p>
            ) : (
              <Table>
                <THead>
                  <tr><TH>Change</TH><TH>Session</TH><TH>Event</TH><TH>Status</TH></tr>
                </THead>
                <TBody>
                  {data!.items.map((r) => (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap">{ACTION_LABELS[r.action]}</TD>
                      <TD>
                        <div>{r.course}</div>
                        <div className="whitespace-nowrap text-xs text-gray-500">{formatDateTime(r.session_start)}</div>
                      </TD>
                      <TD className="text-xs text-gray-600">
                        {r.event ? <><div className="font-medium text-gray-800">{r.event.summary}</div><div>{r.event.location}</div></> : '-'}
                      </TD>
                      <TD className={cn('text-sm', r.status === 'failed' ? 'text-red-700' : 'text-gray-700')}>{outboxStatusText(r)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </>
        )}
      </CardBody>
    </Card>
  )
}
