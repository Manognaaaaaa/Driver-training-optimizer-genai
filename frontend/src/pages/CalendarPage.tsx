import type { DatesSetArg, EventClickArg, EventContentArg, EventInput } from '@fullcalendar/core'
import dayGridPlugin from '@fullcalendar/daygrid'
import FullCalendar from '@fullcalendar/react'
import timeGridPlugin from '@fullcalendar/timegrid'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { SessionDrawer } from '../components/sessions/SessionDrawer'
import { SessionForm } from '../components/sessions/SessionForm'
import { Button, Callout, Card, CardBody, CourseDot, ErrorState, LoadingState, cn, courseAccent } from '../components/ui'
import { apiGet } from '../lib/api'
import { accentColor, addDays, firstDate, nextSessionHint, parseScheduleParams, parseSessionIds } from '../lib/calendarFilter'
import { formatDate, formatDateTime } from '../lib/format'
import { queryKeys, toQuery, useAll, useDepots, type Course, type Page, type TrainingSession } from '../lib/resources'
import { useSimState } from '../lib/sim'
import { W } from '../lib/wording'

/** Local date-time without a zone, the way the API stores times: "2026-01-11T00:00:00". */
function naive(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`
}

/** Grey diagonal stripes for a cancelled session. */
const STRIPES = 'repeating-linear-gradient(135deg, rgba(156,163,175,0.28) 0 4px, transparent 4px 9px)'
/** How far ahead the "next session" hint looks after the visible range. */
const HINT_WEEKS = 8

export default function CalendarPage() {
  const sim = useSimState()
  const { data: courses } = useAll<Course>('courses')
  const { data: depots = [] } = useDepots()
  const [range, setRange] = useState<{ start: string; end: string; month: boolean } | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<TrainingSession | 'new' | null>(null)
  const calendar = useRef<FullCalendar>(null)

  // Every filter lives in the link, so a page can send a manager straight to "next week's First Aid".
  const [search, setSearch] = useSearchParams()
  const { courseId, depotId, from, sessionIds: onlyIds } = parseScheduleParams(search)
  const setParam = (key: string, value: string | null) =>
    setSearch((p) => {
      const next = new URLSearchParams(p)
      if (value === null) next.delete(key)
      else next.set(key, value)
      return next
    }, { replace: true })
  const toggle = (key: 'course' | 'depot', id: number, current: number | null) => setParam(key, current === id ? null : String(id))

  const only = useQuery({
    queryKey: ['sessions', 'ids', onlyIds],
    queryFn: ({ signal }) => apiGet<Page<TrainingSession>>(`/api/sessions?ids=${onlyIds!.join(',')}&limit=200`, signal),
    enabled: onlyIds !== null,
  })

  const params = { start: range?.start, end: range?.end, course_id: courseId ?? '', depot_id: depotId ?? '' }
  const events = useQuery({
    queryKey: queryKeys.calendar(params),
    queryFn: ({ signal }) => apiGet<TrainingSession[]>(`/api/calendar${toQuery(params)}`, signal),
    enabled: range !== null,
    placeholderData: (prev) => prev,
  })

  const rawSessions = search.get('sessions')
  const onlySet = useMemo(() => {
    const ids = parseSessionIds(rawSessions)
    return ids ? new Set(ids) : null
  }, [rawSessions])
  const data = events.data
  const shown = useMemo(() => (data ?? []).filter((s) => !onlySet || onlySet.has(s.id)), [data, onlySet])
  const items: EventInput[] = useMemo(
    () =>
      shown.map((s) => {
        const cancelled = s.status === 'cancelled'
        const colour = accentColor(courseAccent(s.course_id).dot)
        return {
          id: String(s.id),
          title: s.course_name,
          start: s.start,
          end: s.end,
          backgroundColor: cancelled ? '#f3f4f6' : `color-mix(in srgb, ${colour} 22%, white)`,
          borderColor: cancelled ? '#9ca3af' : colour,
          textColor: cancelled ? '#6b7280' : '#111827',
          extendedProps: { session: s },
        }
      }),
    [shown],
  )

  // Empty week for the chosen course: look up to 8 weeks past the visible range for the next one.
  const course = courses?.items.find((c) => c.id === courseId)
  const emptyForCourse =
    courseId !== null && !onlyIds && range !== null && events.isSuccess && !events.isPlaceholderData &&
    !shown.some((s) => s.course_id === courseId && s.status !== 'cancelled')
  const ahead = { start: range?.end, end: range ? addDays(range.end, HINT_WEEKS * 7) : undefined, course_id: courseId ?? '', depot_id: depotId ?? '' }
  const later = useQuery({
    queryKey: queryKeys.calendar({ ...ahead, hint: 1 }),
    queryFn: ({ signal }) => apiGet<TrainingSession[]>(`/api/calendar${toQuery(ahead)}`, signal),
    enabled: emptyForCourse,
  })
  const next = emptyForCourse && later.data && range ? nextSessionHint(later.data, range.end) : null

  if (sim.isPending) return <LoadingState message="Loading the calendar..." />
  if (sim.isError) return <ErrorState title="Could not load the calendar" message={sim.error.message} onRetry={() => sim.refetch()} />
  if (onlyIds && only.isPending) return <LoadingState message="Finding the sessions..." />
  const onlyStarts = (only.data?.items ?? []).map((s) => s.start)
  const startDate = from || (onlyIds && firstDate(onlyStarts)) || sim.data.now.slice(0, 10)
  const clearOnly = () => setParam('sessions', null)
  const goTo = (iso: string) => {
    const day = iso.slice(0, 10)
    calendar.current?.getApi().gotoDate(day)
    setParam('from', day)
  }
  const where = depotId !== null ? depots.find((d) => d.id === depotId)?.name : undefined
  const span = range?.month ? 'in this view' : 'this week'

  return (
    <div className="space-y-6">
      <PageHeader
        title={W.schedule}
        description="Every training session, coloured by course. Click a session to see who is booked on it."
        actions={<Button onClick={() => setEditing('new')}>New session</Button>}
      />
      <div className="space-y-3">
        <ChipRow label="Course">
          {courses?.items.map((c) => (
            <Chip key={c.id} on={courseId === c.id} onClick={() => toggle('course', c.id, courseId)}>
              <CourseDot course={c.id} />
              {c.name}
            </Chip>
          ))}
        </ChipRow>
        <ChipRow label="Depot">
          {depots.map((d) => (
            <Chip key={d.id} on={depotId === d.id} onClick={() => toggle('depot', d.id, depotId)}>
              {d.name}
            </Chip>
          ))}
          {events.isFetching && <span className="self-center text-xs text-gray-600">Updating...</span>}
        </ChipRow>
        <Legend courses={courses?.items ?? []} />
      </div>
      {onlyIds && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
          <p>
            {only.isError
              ? 'Could not find those sessions.'
              : <>Showing only the {onlyStarts.length} session{onlyStarts.length === 1 ? '' : 's'} changed by the option you chose
                {onlyStarts.length > 0 && <>, from {formatDate([...onlyStarts].sort()[0])} to {formatDate([...onlyStarts].sort().at(-1)!)}</>}.
                Use the arrows to see the following weeks.</>}
          </p>
          <span className="flex gap-3">
            <button type="button" onClick={() => window.history.back()} className="font-medium text-emerald-900 underline">Back</button>
            <button type="button" onClick={clearOnly} className="font-medium text-emerald-900 underline">Show every session</button>
          </span>
        </div>
      )}
      {emptyForCourse && course && (later.isSuccess || later.isError) && (
        <Callout
          title={`No ${course.name} sessions ${span}${where ? ` at ${where}` : ''}.`}
          action={next && <Button size="sm" variant="secondary" onClick={() => goTo(next.start)}>Go to that week</Button>}
        >
          {later.isError
            ? 'Could not look further ahead.'
            : next
              ? `The next one is ${formatDateTime(next.start)}.`
              : `There are none in the ${HINT_WEEKS} weeks after this either.`}
        </Callout>
      )}
      {events.isError && <ErrorState title="Could not load sessions" message={events.error.message} onRetry={() => events.refetch()} />}
      <Card>
        <CardBody className="calendar">
          <FullCalendar
            ref={calendar}
            key={startDate}
            plugins={[timeGridPlugin, dayGridPlugin]}
            initialView="timeGridWeek"
            initialDate={startDate}
            headerToolbar={{ left: 'prev,next today', center: 'title', right: 'timeGridWeek,dayGridMonth' }}
            buttonText={{ today: 'This week', week: 'Week', month: 'Month' }}
            buttonHints={{ prev: 'Previous $0', next: 'Next $0', today: 'Go to today (demo date)' }}
            locale="en-GB"
            titleFormat={{ day: 'numeric', month: 'short', year: 'numeric' }}
            dayHeaderFormat={{ weekday: 'short', day: 'numeric', month: 'short' }}
            now={sim.data.now}
            nowIndicator
            firstDay={0}
            slotMinTime="08:00:00"
            slotMaxTime="23:00:00"
            allDaySlot={false}
            height="auto"
            eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
            slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
            dayMaxEventRows={4}
            events={items}
            viewDidMount={(arg) => arg.el.closest('.fc')?.querySelectorAll('.fc-icon').forEach((i) => i.setAttribute('aria-hidden', 'true'))}
            datesSet={(arg: DatesSetArg) => setRange({ start: naive(arg.start), end: naive(arg.end), month: arg.view.type === 'dayGridMonth' })}
            eventClick={(arg: EventClickArg) => setOpenId(Number(arg.event.id))}
            eventContent={(arg: EventContentArg) => <EventBox arg={arg} />}
          />
        </CardBody>
      </Card>
      <SessionDrawer id={openId} onClose={() => setOpenId(null)} onEdit={(s) => setEditing(s)} />
      {editing && <SessionForm session={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="w-14 text-small font-medium text-gray-600">{label}</span>
      {children}
    </div>
  )
}

/** A filter chip. Click it again to clear it. */
function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-2 rounded-full px-3 py-1 text-small font-medium ring-1 ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
        on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50',
      )}
    >
      {children}
    </button>
  )
}

function EventBox({ arg }: { arg: EventContentArg }) {
  const s = arg.event.extendedProps.session as TrainingSession
  const cancelled = s.status === 'cancelled'
  const accent = courseAccent(s.course_id)
  if (arg.view.type === 'dayGridMonth') {
    return (
      <div className={cn('flex w-full items-center gap-1 overflow-hidden px-1 text-xs leading-tight', cancelled && 'text-gray-400 line-through')}>
        <span className={cn('h-2 w-2 shrink-0 rounded-full', cancelled ? 'bg-gray-300' : accent.dot)} aria-hidden="true" />
        <span className="font-medium">{arg.timeText}</span> <span className="truncate">{s.course_name}</span>
      </div>
    )
  }
  const pct = s.capacity ? Math.min(s.booked / s.capacity, 1) * 100 : 0
  return (
    <div
      className="flex h-full flex-col gap-0.5 overflow-hidden px-1 py-0.5 text-xs leading-tight"
      style={cancelled ? { backgroundImage: STRIPES } : undefined}
      title={cancelled ? `${s.course_name} (cancelled)` : undefined}
    >
      <span className="font-medium">{arg.timeText}</span>
      <span className={cn('truncate font-semibold', cancelled && 'line-through')}>{s.course_name}</span>
      <span className="flex items-center justify-between gap-1 opacity-80">
        <span className="truncate">{cancelled ? 'Cancelled' : s.room_name}</span>
        <span className="tabular-nums">{s.booked}/{s.capacity}</span>
      </span>
      {!cancelled && (
        <span className="mt-auto block h-1 w-full overflow-hidden rounded-full bg-white/70" aria-hidden="true">
          <span className={cn('block h-full rounded-full', accent.dot)} style={{ width: `${pct}%`, filter: 'brightness(0.8)' }} />
        </span>
      )}
    </div>
  )
}

function Legend({ courses }: { courses: Course[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600" aria-label="Colour key">
      {courses.map((c) => (
        <li key={c.id} className="flex items-center gap-1.5">
          <CourseDot course={c.id} />
          {c.name}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span className="h-3 w-3 rounded-sm border border-gray-400 bg-gray-100" style={{ backgroundImage: STRIPES }} aria-hidden="true" />
        Cancelled
      </li>
    </ul>
  )
}
