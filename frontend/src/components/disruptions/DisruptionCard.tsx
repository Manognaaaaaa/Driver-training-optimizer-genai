import { BookX, CalendarClock, CalendarX, CircleCheck, DoorClosed, Info, UserMinus, UserX, Users, type LucideIcon } from 'lucide-react'
import { reportDiscardedToast } from '../../lib/toasts'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '../../lib/api'
import {
  EVENT_LABELS, STATUS_INFO, affectedSessionIds, appliedText, buildChoices, clearMatch, confirmBlocker, eventFacts, fetchDisruption,
  matchPercent, nothingFound, pendingReason, sessionChoiceText, sourceLabel, useConfirm, useReject,
  type Disruption, type DisruptionEventView, type EventPick, type EventType,
} from '../../lib/disruptions'
import { formatDate } from '../../lib/format'
import { useAlerts } from '../../lib/tracking'
import { Badge, Button, Callout, Card, ErrorState, cn, useToast } from '../ui'
import { plainError } from '../../lib/plainErrors'

const TYPE_ICONS: Record<EventType, LucideIcon> = {
  trainer_absent: UserX, room_closed: DoorClosed, session_cancelled: CalendarX, driver_absent: UserMinus, other: Info,
}
const FACT_ICONS = { who: Users, when: CalendarClock, effect: BookX }

/** One problem report: what was understood as sentence cards, the choices still needed, and Confirm or Discard.
 *  Mount it with key={d.id} so the picks start empty for each new report. */
export function DisruptionCard({ d, onChange, onUseManual }: {
  d: Disruption
  onChange: (d: Disruption) => void
  onUseManual?: () => void
}) {
  const [picks, setPicks] = useState<Record<number, EventPick>>({})
  const confirm = useConfirm()
  const reject = useReject()
  const toast = useToast()
  const pending = d.status === 'parsed' || d.status === 'needs_confirmation'
  const info = STATUS_INFO[d.status]
  const blocker = pending ? confirmBlocker(d.events, picks) : null

  const setPick = (index: number, pick: EventPick) => setPicks((all) => ({ ...all, [index]: pick }))

  // Shown as discarded at once; put back with a plain message if the server refuses.
  const doDiscard = () => {
    onChange({ ...d, status: 'rejected' })
    reject.mutate(d.id, {
      onSuccess: (out) => { toast.success(reportDiscardedToast); onChange(out) },
      onError: () => onChange(d),      // the card shows "Could not discard the report" below
    })
  }

  const doConfirm = () =>
    confirm.mutate({ id: d.id, choices: buildChoices(picks, d.events) }, {
      onSuccess: (out) => {
        toast.success(appliedText(out))
        onChange(out)
      },
      onError: async (err) => {
        if (err instanceof ApiError && err.code === 'unresolved') {
          onChange(await fetchDisruption(d.id))     // the server stored the new matches; show them
        }
      },
    })

  return (
    <Card role="region" aria-labelledby={`report-${d.id}`} data-testid="report-card">
      <div className="space-y-4 p-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={info.tone}>{info.label}</Badge>
            <span className="text-xs text-gray-600">{sourceLabel(d)}{d.sim_time && <> · Reported {formatDate(d.sim_time)}</>}</span>
          </div>
          <h2 id={`report-${d.id}`} className="text-section text-gray-900">{d.raw_text ? `"${d.raw_text}"` : 'Filled in with the form'}</h2>
        </div>

        {d.status === 'failed' && (
          <Callout tone="warning" title="The app could not understand this message"
            action={onUseManual && <Button size="sm" variant="secondary" onClick={onUseManual}>Fill in a form instead</Button>}>
            Try saying who or what, and when, for example "Trainer Ahmed is off sick next Tuesday".
          </Callout>
        )}

        {d.events.length > 0 && (
          <ol className="space-y-3">
            {d.events.map((e, i) => (
              <EventCard key={e.index} e={e} n={d.events.length > 1 ? i + 1 : null} pick={picks[e.index]} editable={pending}
                onPick={(p) => setPick(e.index, p)} />
            ))}
          </ol>
        )}

        {d.status === 'applied' && <Applied d={d} />}
        {confirm.isError && !(confirm.error instanceof ApiError && confirm.error.code === 'unresolved') && (
          <ErrorState title="Could not apply the change" message={plainError(confirm.error)} />
        )}
        {reject.isError && <ErrorState title="Could not discard the report" message={plainError(reject.error)} />}

        {(pending || d.status === 'failed') && (
          <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4">
            {pending && (
              <Button disabled={blocker !== null} loading={confirm.isPending} onClick={doConfirm}>
                {confirm.isPending ? 'Applying...' : 'Confirm and apply'}
              </Button>
            )}
            <Button variant="ghost" loading={reject.isPending} onClick={doDiscard}>
              Discard
            </Button>
            {pending && (
              <span className={cn('text-small', blocker ? 'text-amber-800' : 'text-gray-600')} data-testid="confirm-reason">
                {blocker ?? 'Nothing changes until you confirm.'}
              </span>
            )}
          </div>
        )}
      </div>
    </Card>
  )
}

/** The green "done" message, with links to the changed sessions and to any problem it opened or updated. */
function Applied({ d }: { d: Disruption }) {
  const ids = affectedSessionIds(d)
  const changed = d.alerts.filter((a) => a.change)
  const alerts = useAlerts({ limit: 100 })
  const problemId = (course: string) => alerts.data?.items.find((a) => a.course_name === course && a.status !== 'resolved')?.id
  return (
    <Callout tone="success" title={appliedText(d)}
      action={ids.length > 0 && (
        <Link to={`/schedule?sessions=${ids.join(',')}`} className="inline-block rounded-lg bg-white px-3.5 py-2 text-small font-medium text-emerald-900 ring-1 ring-inset ring-emerald-300 hover:bg-emerald-50">
          See it on the schedule
        </Link>
      )}>
      {changed.length > 0 && (
        <ul className="mt-1 space-y-0.5" data-testid="changed-problems">
          {changed.map((a) => {
            const id = problemId(a.course)
            return (
              <li key={a.course}>
                {a.course}: {a.change === 'opened' ? 'a new problem was opened' : 'its problem was updated'}.{' '}
                {id && <Link to={`/action-needed/${id}`} className="font-medium text-emerald-900 underline">Open the problem</Link>}
              </li>
            )
          })}
        </ul>
      )}
    </Callout>
  )
}

function EventCard({ e, n, pick, editable, onPick }: {
  e: DisruptionEventView
  n: number | null
  pick: EventPick | undefined
  editable: boolean
  onPick: (p: EventPick) => void
}) {
  const skipped = pick?.skip || e.status === 'skipped'
  const waiting = editable ? pendingReason(e, pick) : null
  const clear = clearMatch(e)
  const found = e.status === 'resolved' || (clear !== null && pick?.key === undefined)
  const none = nothingFound(e)
  const candidates = e.match && e.status !== 'resolved' && e.match.status !== 'resolved' && !clear && !none ? e.match.candidates : []
  const Icon = TYPE_ICONS[e.event_type]
  const facts = eventFacts(e, formatDate)
  return (
    <li className={cn('space-y-3 rounded-xl border p-4', skipped ? 'border-gray-200 bg-gray-50 opacity-75' : waiting && !none ? 'border-amber-300 bg-amber-50/40' : 'border-gray-200 bg-white')}
      data-testid="event-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-50 text-brand-700"><Icon className="h-4 w-4" aria-hidden="true" /></span>
        <p className="text-body font-medium text-gray-900">{n !== null && <span className="text-gray-500">{n}. </span>}{EVENT_LABELS[e.event_type]}</p>
        {found && !skipped && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800" data-testid="found">
            <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> found
          </span>
        )}
        {skipped && <Badge>Skipped</Badge>}
      </div>

      {facts.length > 0 && !skipped && (
        <dl className="grid gap-1.5 sm:grid-cols-3">
          {facts.map((f) => {
            const FIcon = FACT_ICONS[f.kind]
            return (
              <div key={f.label} className="flex items-start gap-2 text-small">
                <FIcon className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                <div><dt className="text-xs text-gray-500">{f.label}</dt><dd className="font-medium text-gray-900">{f.value}</dd></div>
              </div>
            )
          })}
        </dl>
      )}

      {e.sessions.length > 0 && !skipped && (
        <details className="text-small text-gray-700">
          <summary className="cursor-pointer font-medium text-brand-700">Sessions affected ({e.sessions.length})</summary>
          <ul className="mt-1 space-y-0.5 pl-1">
            {e.sessions.map((s) => <li key={s.key}>{sessionChoiceText(s)}</li>)}
          </ul>
        </details>
      )}

      {none && !skipped && (
        <div className="rounded-lg bg-amber-50 px-3 py-2 text-small text-amber-900" data-testid="nothing-found">
          <p>{e.message ?? 'Nothing on the schedule matches this.'}</p>
          {e.start_date && (
            <Link to={`/schedule?from=${e.start_date.slice(0, 10)}`} className="font-medium underline">See that day on the schedule</Link>
          )}
        </div>
      )}
      {!none && e.message && !skipped && e.status !== 'resolved' && !clear && <p className="text-small text-amber-800">{e.message}</p>}
      {e.warnings.map((w) => <p key={w} className="text-xs text-amber-700">{w}</p>)}

      {editable && !skipped && candidates.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-small font-medium text-gray-800">Who did you mean?</legend>
          {candidates.map((c) => (
            <ChoiceCard key={c.key} name={`event-${e.index}`} checked={pick?.key === c.key} onChange={() => onPick({ key: c.key })}
              title={c.label} detail={matchPercent(c.score)} />
          ))}
        </fieldset>
      )}

      {editable && !skipped && e.session_candidates.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-small font-medium text-gray-800">Which session?</legend>
          {e.session_candidates.map((s) => (
            <ChoiceCard key={s.key} name={`session-${e.index}`} checked={pick?.session_keys?.[0] === s.key}
              onChange={() => onPick({ session_keys: [s.key] })} title={s.label} detail={`${s.room}, with ${s.trainer}, ${s.booked} booked`} />
          ))}
        </fieldset>
      )}

      {editable && (none || skipped || e.status === 'unsupported') && (
        <Button size="sm" variant="ghost" onClick={() => onPick(skipped ? {} : { skip: true })}>
          {skipped ? 'Undo skip' : 'Skip this item'}
        </Button>
      )}
    </li>
  )
}

function ChoiceCard({ name, checked, onChange, title, detail }: { name: string; checked: boolean; onChange: () => void; title: string; detail: string }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-small',
      checked ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500' : 'border-gray-200 bg-white hover:bg-gray-50')}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="mt-0.5 accent-brand-600" />
      <span><span className="font-medium text-gray-900">{title}</span><span className="block text-xs text-gray-600">{detail}</span></span>
    </label>
  )
}
