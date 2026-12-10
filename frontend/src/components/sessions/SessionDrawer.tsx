import { useState } from 'react'
import { errorText, Facts, Section, SHIFT_LABELS, StatusBadge } from '../../pages/master/shared'
import { formatDateTime, formatTime } from '../../lib/format'
import { useAction, useDetail, useList, useRemove, type Driver, type SessionDetail, type TrainingSession } from '../../lib/resources'
import { useSimState } from '../../lib/sim'
import { Badge, Button, ConfirmDialog, Drawer, ErrorState, FillBar, Input, LoadingState, useToast } from '../ui'

const SOURCE_LABELS: Record<string, string> = { seed: 'Original schedule', plan: 'Added by an option', manual: 'Added by hand' }

export function SessionDrawer({ id, onClose, onEdit }: { id: number | null; onClose: () => void; onEdit: (s: TrainingSession) => void }) {
  const toast = useToast()
  const { data: sim } = useSimState()
  const { data: s, isPending, isError, error } = useDetail<SessionDetail>('sessions', id)
  const cancelSession = useRemove('sessions')
  const booking = useAction('enrollments')
  const [confirm, setConfirm] = useState(false)

  const upcoming = !!s && !!sim && s.status === 'scheduled' && s.start > sim.now

  const doCancel = () =>
    s &&
    cancelSession.mutate(s.id, {
      onSuccess: () => toast.success('The session was cancelled. Its bookings were cancelled too.'),
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setConfirm(false),
    })
  const cancelBooking = (enrollmentId: number, name: string) =>
    booking.mutate(
      { method: 'PATCH', path: `/api/enrollments/${enrollmentId}`, body: { status: 'cancelled' } },
      { onSuccess: () => toast.success(`Booking for ${name} was cancelled.`), onError: (e) => toast.error(errorText(e)) },
    )

  return (
    <Drawer
      open={id !== null}
      onClose={onClose}
      title={s?.course_name ?? 'Session'}
      subtitle={s ? `${formatDateTime(s.start)} to ${formatTime(s.end)} · ${s.room_name}` : undefined}
      actions={upcoming && s && <Button variant="secondary" size="sm" onClick={() => onEdit(s)}>Edit</Button>}
    >
      {isPending ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState message={error.message} />
      ) : (
        <>
          <Facts
            items={[
              ['Trainer', s.trainer_name],
              ['Room', `${s.room_name}, ${s.depot_name}`],
              ['Status', <StatusBadge key="status" status={s.status} />],
              ['Source', SOURCE_LABELS[s.source] ?? s.source],
            ]}
          />
          <Section title="Seats filled">
            <FillBar booked={s.booked} capacity={s.capacity} status={s.status} />
          </Section>
          <Section title={`Roster (${s.roster.length})`}>
            {s.roster.length === 0 ? (
              <p className="text-sm text-gray-500">Nobody is booked yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {s.roster.map((r) => (
                  <li key={r.enrollment_id} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="min-w-0">
                      <span className="font-medium">{r.driver_name}</span>
                      <span className="text-gray-500"> · {r.employee_code} · {SHIFT_LABELS[r.shift]}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <StatusBadge status={r.status} />
                      {upcoming && r.status === 'booked' && (
                        <Button variant="ghost" size="sm" onClick={() => cancelBooking(r.enrollment_id, r.driver_name)} disabled={booking.isPending}>
                          Cancel
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {upcoming && <BookDriver sessionId={s.id} full={s.booked >= s.capacity} />}
          {upcoming && (
            <Section title="Manage">
              <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>Cancel session</Button>
              <ConfirmDialog
                open={confirm}
                title="Cancel this session?"
                message={`All ${s.booked} bookings on it will be cancelled. This cannot be undone.`}
                confirmLabel="Cancel session"
                busy={cancelSession.isPending}
                onConfirm={doCancel}
                onCancel={() => setConfirm(false)}
              />
            </Section>
          )}
        </>
      )}
    </Drawer>
  )
}

function BookDriver({ sessionId, full }: { sessionId: number; full: boolean }) {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const term = search.trim()
  const { data } = useList<Driver>('drivers', { search: term, active: true, limit: 6 }, term.length >= 2)
  const book = useAction('enrollments')

  const doBook = (d: Driver) =>
    book.mutate(
      { method: 'POST', path: '/api/enrollments', body: { driver_id: d.id, session_id: sessionId } },
      {
        onSuccess: () => {
          toast.success(`${d.name} was booked.`)
          setSearch('')
        },
        onError: (e) => toast.error(errorText(e)),
      },
    )

  return (
    <Section title="Book a driver">
      {full ? (
        <p className="text-sm text-gray-500">This session is full.</p>
      ) : (
        <>
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Type a name or employee code" aria-label="Find a driver to book" />
          {term.length >= 2 && data && (
            <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
              {data.items.length === 0 && <li className="px-3 py-2 text-gray-500">No active drivers match.</li>}
              {data.items.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                  <span>
                    <span className="font-medium">{d.name}</span>
                    <span className="text-gray-500"> · {d.employee_code} · {d.depot_name}</span> <Badge>{SHIFT_LABELS[d.shift]}</Badge>
                  </span>
                  <Button size="sm" variant="secondary" onClick={() => doBook(d)} disabled={book.isPending}>
                    Book
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-xs text-gray-500">Basic checks run now (free seat, active, not absent, one session a day). Shift checks come later.</p>
        </>
      )}
    </Section>
  )
}
