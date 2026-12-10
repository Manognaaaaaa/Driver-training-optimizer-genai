import { demoReadyToast } from '../lib/toasts'
import {
  CalendarSync, ChevronRight, ChevronsRight, CircleCheck, CircleDashed, FastForward, Gauge, OctagonAlert, Pause, Play, RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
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
  useToast,
} from '../components/ui'
import { ApiError } from '../lib/api'
import { ACTION_LABELS, outboxStatusText, useOutbox, useSyncNow } from '../lib/calendarSync'
import { SPEEDS, syncState, yearProgress, type SyncState } from '../lib/demoYear'
import { formatDateTime, formatNumber, formatPercent, formatSimDate } from '../lib/format'
import { useAdvance, useReset, useSimProgress, useSimState, type AdvanceResult, type CourseProgress } from '../lib/sim'
import { W } from '../lib/wording'
import { plainError } from '../lib/plainErrors'

const STEPS = [
  { days: 1, label: 'Next day', icon: ChevronRight },
  { days: 7, label: 'Next week', icon: ChevronsRight },
  { days: 28, label: 'Jump 4 weeks', icon: FastForward },
]

export default function SimulationPage() {
  const state = useSimState()

  return (
    <div className="space-y-6">
      <PageHeader
        title={W.demo}
        description="This app runs on a demo year. Move the date forward to see training happen, problems appear and the AI respond."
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
          <ClockCard now={state.data.now} seed={state.data.seed} />
          <ProgressCard />
          <CalendarSyncCard />
        </>
      )}
    </div>
  )
}

function NotSeeded() {
  const reset = useReset()
  const toast = useToast()
  return (
    <EmptyState
      title="The demo has not been set up yet"
      message="Create the starting data for 1 January. This takes a few seconds."
      action={
        <Button onClick={() => reset.mutate(undefined, { onSuccess: () => toast.success(demoReadyToast) })} loading={reset.isPending}>
          {reset.isPending ? 'Setting up...' : 'Set up the demo'}
        </Button>
      }
    />
  )
}

function ClockCard({ now, seed }: { now: string; seed: number }) {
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
      <CardBody className="space-y-5">
        <div className="flex flex-wrap items-center gap-5">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            disabled={!playing && (busy || yearOver)}
            aria-pressed={playing}
            aria-label={playing ? 'Pause' : 'Play'}
            className={cn(
              'flex h-16 w-16 shrink-0 items-center justify-center rounded-full text-white shadow-card transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:bg-gray-200 disabled:text-gray-500',
              playing ? 'bg-watch hover:bg-amber-800' : 'bg-brand-700 hover:bg-brand-800',
            )}
          >
            {playing ? <Pause className="h-7 w-7" aria-hidden="true" /> : <Play className="ml-1 h-7 w-7" aria-hidden="true" />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="text-xs uppercase tracking-wide text-gray-500">{W.today}</div>
            <div className="text-2xl font-semibold text-gray-900" data-testid="sim-page-date">{formatSimDate(now)}</div>
            <div className="text-small text-gray-600" role="status">
              {playing
                ? `Playing: one day every ${speed} ${speed === 1 ? 'second' : 'seconds'}. Other open pages update by themselves.`
                : busy ? 'Moving the demo date on...' : yearOver ? 'The demo year is over. Start over to play it again.' : 'Paused.'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Speed">
            <Gauge className="h-4 w-4 text-gray-500" aria-hidden="true" />
            {SPEEDS.map((s) => (
              <button
                key={s.seconds}
                type="button"
                aria-pressed={speed === s.seconds}
                onClick={() => setSpeed(s.seconds)}
                className={cn(
                  'rounded-full px-3 py-1 text-small font-medium ring-1 ring-inset transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
                  speed === s.seconds ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50',
                )}
              >
                {s.label} <span className={speed === s.seconds ? 'text-white/80' : 'text-gray-500'}>({s.seconds} s)</span>
              </button>
            ))}
          </div>
        </div>

        <YearStrip now={now} />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4">
          <div className="flex flex-wrap gap-2">
            {STEPS.map((s) => (
              <Button key={s.days} variant="secondary" icon={<s.icon />} onClick={() => advance.mutate(s.days, {
                  onSuccess: (r) => toast.success(`Moved to ${formatSimDate(r.state.now)}: ${r.sessions_completed} session${r.sessions_completed === 1 ? '' : 's'} took place.`),
                })} disabled={busy || playing}
                loading={advance.isPending && advance.variables === s.days}>
                {s.label}
              </Button>
            ))}
          </div>
          {!confirming && (
            <Button variant="danger" icon={<RotateCcw />} onClick={() => setConfirming(true)} disabled={busy || playing}>
              Start over…
            </Button>
          )}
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
                  onSuccess: () => toast.success(demoReadyToast),
                })}
              >
                Yes, start over
              </Button>
            </div>
          </div>
        )}

        {error && <ErrorState title="That did not work" message={plainError(error)} />}
        {advance.data && !busy && <LastRun result={advance.data} />}
      </CardBody>
    </Card>
  )
}

/** Jan to Dec with the past filled in and a marker at today. */
function YearStrip({ now }: { now: string }) {
  const p = yearProgress(now)
  const pct = (f: number) => `${f * 100}%`
  return (
    <div data-testid="year-strip">
      <div className="mb-1 flex justify-between text-xs text-gray-500">
        <span>Day {p.dayOfYear} of {p.daysInYear}</span>
        <span>{p.daysLeft === 0 ? 'Last day of the year' : `${p.daysLeft} ${p.daysLeft === 1 ? 'day' : 'days'} left`}</span>
      </div>
      <div className="relative h-3 rounded-full bg-gray-100" role="progressbar" aria-label="Demo year so far"
        aria-valuenow={p.dayOfYear} aria-valuemin={1} aria-valuemax={p.daysInYear}>
        <div className="h-full rounded-full bg-brand-500" style={{ width: pct(p.fraction) }} />
        <div className="absolute -top-1 h-5 w-1 -translate-x-1/2 rounded-full bg-brand-800 ring-2 ring-white" style={{ left: pct(p.fraction) }} title={`Today: ${formatSimDate(now)}`} />
      </div>
      <div className="relative mt-1 h-4">
        {p.months.map((m) => (
          <span key={m.label} title={m.label} className={cn('absolute overflow-hidden border-l pl-0.5 text-[11px] leading-4 sm:pl-1',
            m.state === 'current' ? 'border-brand-700 font-semibold text-brand-800' : m.state === 'past' ? 'border-gray-300 text-gray-600' : 'border-gray-200 text-gray-400')}
            style={{ left: pct(m.start), width: pct(m.width) }}>
            <span className="sm:hidden" aria-hidden="true">{m.label[0]}</span>
            <span className="hidden sm:inline">{m.label}</span>
          </span>
        ))}
      </div>
    </div>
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

const SYNC_TONE: Record<SyncState['tone'], { box: string; icon: LucideIcon }> = {
  ok: { box: 'bg-ok-soft text-ok ring-emerald-200', icon: CircleCheck },
  practice: { box: 'bg-gray-100 text-gray-700 ring-gray-200', icon: CircleDashed },
  broken: { box: 'bg-behind-soft text-behind ring-red-200', icon: OctagonAlert },
}

function CalendarSyncCard() {
  const outbox = useOutbox()
  const sync = useSyncNow()
  const toast = useToast()
  const data = outbox.data
  const st = data ? syncState(data) : null
  return (
    <Card>
      <CardHeader
        icon={<CalendarSync />}
        title="Google Calendar"
        description="Sessions added or changed by options you chose, or by hand, go to the shared Google Calendar."
        actions={
          <Button size="sm" variant="secondary" loading={sync.isPending} onClick={() => sync.mutate(undefined, {
            onSuccess: (r) => r.failed > 0
              ? toast.error(`${r.failed} change${r.failed === 1 ? '' : 's'} could not be sent. They will be tried again.`)
              : toast.success(r.mode === 'live' ? `Sent ${r.done} change${r.done === 1 ? '' : 's'} to Google Calendar.` : 'Checked the waiting changes. Practice mode, so nothing was sent to Google.'),
            onError: (e) => toast.error(e.message),
          })}>
            {sync.isPending ? 'Sending...' : 'Send now'}
          </Button>
        }
      />
      <CardBody className="space-y-4">
        {outbox.isPending ? (
          <LoadingState message="Loading the calendar changes..." />
        ) : outbox.isError ? (
          <ErrorState title="Could not load the calendar changes" message={outbox.error.message} onRetry={() => outbox.refetch()} />
        ) : (
          <>
            <div className="flex flex-wrap items-start gap-3">
              <span data-testid="sync-status" data-tone={st!.tone}
                className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-small font-medium ring-1 ring-inset', SYNC_TONE[st!.tone].box)}>
                {(() => { const I = SYNC_TONE[st!.tone].icon; return <I className="h-4 w-4" aria-hidden="true" /> })()}
                {st!.label}
              </span>
              {st!.reason && <p className="pt-1 text-small text-gray-600">{st!.tone === 'broken' ? `Reason: ${st!.reason}` : `Why: ${st!.reason}.`}</p>}
            </div>
            <p className="text-small text-gray-600">
              {data!.counts.pending} waiting, {data!.counts.done} done{data!.counts.failed > 0 ? `, ${data!.counts.failed} could not be sent` : ''}.
            </p>
            {data!.items.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing waiting yet. Using an option or editing a session adds changes here.</p>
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
