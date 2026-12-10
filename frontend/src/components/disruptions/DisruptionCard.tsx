import { useState } from 'react'
import { ApiError } from '../../lib/api'
import {
  EVENT_LABELS, STATUS_INFO, appliedText, buildChoices, canConfirm, fetchDisruption, matchPercent, pendingReason,
  sourceLabel, useConfirm, useReject, type Disruption, type DisruptionEventView, type EventPick,
} from '../../lib/disruptions'
import { formatWhen } from '../../lib/format'
import { RISK_LABELS } from '../../lib/risk'
import { Badge, Button, Card, CardBody, CardHeader, ErrorState, cn, useToast } from '../ui'

/** One disruption: what was understood, what it would change, the pickers, and Confirm or Reject.
 *  Mount it with key={d.id} so the picks start empty for each new disruption. */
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

  const setPick = (index: number, pick: EventPick) => setPicks((all) => ({ ...all, [index]: pick }))

  const doConfirm = () =>
    confirm.mutate({ id: d.id, choices: buildChoices(picks) }, {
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
    <Card>
      <CardHeader
        title={d.raw_text ? `"${d.raw_text}"` : 'Manual entry'}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={info.tone}>{info.label}</Badge>
            <span>{sourceLabel(d)}</span>
            {d.parse?.provider && <span>Read by {d.parse.provider}{d.parse.cache_hit ? ' (from cache)' : ''}</span>}
            {d.sim_time && <span>Reported {formatWhen(d.sim_time)}</span>}
          </span>
        }
      />
      <CardBody className="space-y-3">
        {d.status === 'failed' && (
          <div className="space-y-2">
            <ErrorState title="Not understood" message={d.error ?? 'The AI could not read this message.'} />
            {onUseManual && <Button variant="secondary" onClick={onUseManual}>Use the manual form</Button>}
          </div>
        )}
        {d.events.map((e) => (
          <EventCard key={e.index} e={e} pick={picks[e.index]} editable={pending} onPick={(p) => setPick(e.index, p)} />
        ))}
        {d.status === 'applied' && (
          <div className="rounded-lg bg-green-50 p-3 text-sm text-green-800">
            <p>{appliedText(d)}</p>
            {d.alerts.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {d.alerts.map((a) => (
                  <li key={a.course}>{a.course}: {a.change ? `problem ${a.change}` : 'no change'}{a.change && a.risk_level ? `, now ${(RISK_LABELS[a.risk_level as keyof typeof RISK_LABELS] ?? a.risk_level).toLowerCase()}` : ''}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {confirm.isError && <ErrorState title="Could not apply" message={confirm.error.message} />}
        {reject.isError && <ErrorState title="Could not discard" message={reject.error.message} />}
        {(pending || d.status === 'failed') && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {pending && (
              <Button disabled={!canConfirm(d.events, picks)} loading={confirm.isPending} onClick={doConfirm}>
                {confirm.isPending ? 'Applying...' : 'Confirm and apply'}
              </Button>
            )}
            <Button variant="secondary" loading={reject.isPending}
              onClick={() => reject.mutate(d.id, { onSuccess: (out) => onChange(out) })}>
              Discard
            </Button>
            {pending && <span className="text-xs text-gray-500">Nothing changes until you confirm.</span>}
          </div>
        )}
      </CardBody>
    </Card>
  )
}

function EventCard({ e, pick, editable, onPick }: {
  e: DisruptionEventView
  pick: EventPick | undefined
  editable: boolean
  onPick: (p: EventPick) => void
}) {
  const skipped = pick?.skip || e.status === 'skipped'
  const reason = editable ? pendingReason(e, pick) : null
  const candidates = e.match && e.status !== 'resolved' ? e.match.candidates : []
  return (
    <div className={cn('space-y-2 rounded-lg border p-3', skipped ? 'border-gray-200 bg-gray-50 opacity-75' : reason ? 'border-amber-300 bg-amber-50/40' : 'border-gray-200 bg-white')}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">{EVENT_LABELS[e.event_type]}</Badge>
        <p className="text-sm font-medium text-gray-900">{e.summary}</p>
        {skipped && <Badge>Skipped</Badge>}
      </div>
      {e.effect && !skipped && <p className="text-sm text-gray-700">{e.effect}</p>}
      {e.message && !skipped && e.status !== 'resolved' && <p className="text-sm text-amber-800">{e.message}</p>}
      {e.warnings.map((w) => <p key={w} className="text-xs text-amber-700">{w}</p>)}

      {e.sessions.length > 0 && !skipped && (
        <ul className="space-y-0.5 text-sm text-gray-700">
          {e.sessions.map((s) => (
            <li key={s.key}>{s.label} with {s.trainer} in {s.room}: {s.booked} booked</li>
          ))}
        </ul>
      )}

      {editable && !skipped && candidates.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-xs font-medium text-gray-600">Did you mean</legend>
          {candidates.map((c) => (
            <label key={c.key} className="flex items-center gap-2 text-sm">
              <input type="radio" name={`event-${e.index}`} checked={pick?.key === c.key} onChange={() => onPick({ key: c.key })} />
              <span>{c.label}</span>
              <span className="text-xs text-gray-500">{matchPercent(c.score)}</span>
            </label>
          ))}
        </fieldset>
      )}

      {editable && !skipped && e.session_candidates.length > 0 && (
        <fieldset className="space-y-1">
          <legend className="text-xs font-medium text-gray-600">Which session</legend>
          {e.session_candidates.map((s) => (
            <label key={s.key} className="flex items-center gap-2 text-sm">
              <input type="radio" name={`session-${e.index}`} checked={pick?.session_keys?.[0] === s.key}
                onChange={() => onPick({ session_keys: [s.key] })} />
              <span>{s.label} with {s.trainer} in {s.room}</span>
              <span className="text-xs text-gray-500">{s.booked} booked</span>
            </label>
          ))}
        </fieldset>
      )}

      {editable && (
        <div className="flex items-center gap-3">
          <Button size="sm" variant="ghost" onClick={() => onPick(skipped ? {} : { skip: true })}>
            {skipped ? 'Undo skip' : 'Skip this event'}
          </Button>
          {reason && <span className="text-xs text-amber-800">{reason}</span>}
        </div>
      )}
    </div>
  )
}
