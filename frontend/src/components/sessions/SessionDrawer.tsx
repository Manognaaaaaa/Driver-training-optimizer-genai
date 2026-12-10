import { Clock, DoorOpen, MapPin, Moon, Repeat, Sun, UserRound, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { errorText, Section, SHIFT_LABELS, StatusBadge } from '../../pages/master/shared'
import { formatDateTime, formatTime } from '../../lib/format'
import { useAction, useDetail, useList, useRemove, type Driver, type SessionDetail, type TrainingSession } from '../../lib/resources'
import { useSimState } from '../../lib/sim'
import { Button, ConfirmDialog, CourseDot, Drawer, ErrorState, FillBar, Input, LoadingState, cn, courseAccent, useToast } from '../ui'
import { plainError } from '../../lib/plainErrors'

const SOURCE_LABELS: Record<string, string> = { seed: 'Original schedule', plan: 'Added by an option', manual: 'Added by hand' }
const SHIFT_ICONS: Record<string, LucideIcon> = { day: Sun, night: Moon, rotating: Repeat }

export function SessionDrawer({ id, onClose, onEdit }: { id: number | null; onClose: () => void; onEdit: (s: TrainingSession) => void }) {
  const toast = useToast()
  const { data: sim } = useSimState()
  const { data: s, isPending, isError, error, refetch } = useDetail<SessionDetail>('sessions', id)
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
      actions={upcoming && s && <Button variant="secondary" size="sm" onClick={() => onEdit(s)}>Edit session</Button>}
    >
      {isPending ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState title="Could not load this session" message={plainError(error)} onRetry={() => refetch()} />
      ) : (
        <>
          <div className={cn('space-y-2.5 rounded-xl border border-l-4 border-gray-200 bg-gray-50/60 px-4 py-3', courseAccent(s.course_id).border)}>
            <p className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 font-semibold text-gray-900">
                <CourseDot course={s.course_id} className="h-3 w-3" />
                <span className="truncate">{s.course_name}</span>
              </span>
              <StatusBadge status={s.status} />
            </p>
            <IconRow icon={Clock} label="When">{formatDateTime(s.start)} to {formatTime(s.end)}</IconRow>
            <IconRow icon={UserRound} label="Trainer">{s.trainer_name}</IconRow>
            <IconRow icon={DoorOpen} label="Room">{s.room_name}</IconRow>
            <IconRow icon={MapPin} label="Depot">{s.depot_name}</IconRow>
            <p className="text-xs text-gray-500">{SOURCE_LABELS[s.source] ?? s.source}</p>
          </div>
          <Section title="Seats">
            <p className="mb-1.5 text-sm text-gray-900">
              <span className="font-semibold tabular-nums">{s.booked} of {s.capacity}</span> booked
              {s.status === 'scheduled' && (
                <span className="text-gray-500"> · {s.booked >= s.capacity ? 'full' : `${s.capacity - s.booked} seat${s.capacity - s.booked === 1 ? '' : 's'} left`}</span>
              )}
            </p>
            <FillBar booked={s.booked} capacity={s.capacity} status={s.status} />
          </Section>
          <Section title={`Who is booked (${s.roster.length})`}>
            {s.roster.length === 0 ? (
              <p className="text-sm text-gray-500">Nobody is booked yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {s.roster.map((r) => (
                  <li key={r.enrollment_id} className="flex items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate">
                        <span className="font-medium text-gray-900">{r.driver_name}</span>
                        <span className="text-gray-500"> · {r.employee_code}</span>
                      </span>
                      <ShiftChip shift={r.shift} />
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <StatusBadge status={r.status} />
                      {upcoming && r.status === 'booked' && (
                        <Button variant="ghost" size="sm" onClick={() => cancelBooking(r.enrollment_id, r.driver_name)} disabled={booking.isPending}>
                          Cancel booking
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
            <Section title="Cancel">
              <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>Cancel this session</Button>
              <ConfirmDialog
                open={confirm}
                title="Cancel this session?"
                message={`All ${s.booked} bookings on it will be cancelled. This cannot be undone.`}
                confirmLabel="Cancel this session"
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
                    <span className="text-gray-500"> · {d.employee_code} · {d.depot_name}</span> <ShiftChip shift={d.shift} />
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

/** One fact about the session, with an icon. The label is for screen readers; the icon says it on screen. */
function IconRow({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <p className="flex items-center gap-2.5 text-sm text-gray-800">
      <Icon className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
      <span className="sr-only">{label}: </span>
      {children}
    </p>
  )
}

/** The driver's shift as a small chip: Day, Night or Rotating. */
function ShiftChip({ shift }: { shift: string }) {
  const Icon = SHIFT_ICONS[shift] ?? Repeat
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
      <Icon className="h-3 w-3" aria-hidden="true" />
      {SHIFT_LABELS[shift] ?? shift}
    </span>
  )
}
