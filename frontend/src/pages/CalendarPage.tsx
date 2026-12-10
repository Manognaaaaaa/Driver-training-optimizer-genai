import type { DatesSetArg, EventClickArg, EventContentArg, EventInput } from '@fullcalendar/core'
import dayGridPlugin from '@fullcalendar/daygrid'
import FullCalendar from '@fullcalendar/react'
import timeGridPlugin from '@fullcalendar/timegrid'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { SessionDrawer } from '../components/sessions/SessionDrawer'
import { SessionForm } from '../components/sessions/SessionForm'
import { Button, Card, CardBody, ErrorState, LoadingState, Select, cn } from '../components/ui'
import { apiGet } from '../lib/api'
import { firstDate, parseSessionIds } from '../lib/calendarFilter'
import { formatDate } from '../lib/format'
import { FILL_COLORS, FILL_LABELS, fillLevel, type FillLevel } from '../lib/fill'
import { queryKeys, toQuery, useAll, useDepots, type Course, type Page, type TrainingSession } from '../lib/resources'
import { useSimState } from '../lib/sim'
import { W } from '../lib/wording'

/** Local date-time without a zone, the way the API stores times: "2026-01-11T00:00:00". */
function naive(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`
}

export default function CalendarPage() {
  const sim = useSimState()
  const { data: courses } = useAll<Course>('courses')
  const { data: depots = [] } = useDepots()
  const [courseId, setCourseId] = useState('')
  const [depotId, setDepotId] = useState('')
  const [range, setRange] = useState<{ start: string; end: string } | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<TrainingSession | 'new' | null>(null)
  // ?sessions=1,2,3: show only these sessions (from an approved plan's result banner).
  const [search, setSearch] = useSearchParams()
  const onlyIds = parseSessionIds(search.get('sessions'))
  const only = useQuery({
    queryKey: ['sessions', 'ids', onlyIds],
    queryFn: ({ signal }) => apiGet<Page<TrainingSession>>(`/api/sessions?ids=${onlyIds!.join(',')}&limit=200`, signal),
    enabled: onlyIds !== null,
  })

  const params = { start: range?.start, end: range?.end, course_id: courseId, depot_id: depotId }
  const events = useQuery({
    queryKey: queryKeys.calendar(params),
    queryFn: ({ signal }) => apiGet<TrainingSession[]>(`/api/calendar${toQuery(params)}`, signal),
    enabled: range !== null,
    placeholderData: (prev) => prev,
  })

  const onlyKey = onlyIds?.join(',') ?? ''
  const onlySet = useMemo(() => (onlyKey ? new Set(onlyKey.split(',').map(Number)) : null), [onlyKey])
  const items: EventInput[] = useMemo(
    () =>
      (events.data ?? []).filter((s) => !onlySet || onlySet.has(s.id)).map((s) => {
        const level = fillLevel(s.fill_rate, s.status)
        const c = FILL_COLORS[level]
        return {
          id: String(s.id),
          title: s.course_name,
          start: s.start,
          end: s.end,
          backgroundColor: c.bg,
          borderColor: c.border,
          textColor: c.text,
          classNames: level === 'cancelled' ? ['line-through'] : [],
          extendedProps: { session: s, level },
        }
      }),
    [events.data, onlySet],
  )

  if (sim.isPending) return <LoadingState message="Loading the calendar..." />
  if (sim.isError) return <ErrorState title="Could not load the calendar" message={sim.error.message} onRetry={() => sim.refetch()} />
  if (onlyIds && only.isPending) return <LoadingState message="Finding the sessions..." />
  const onlyStarts = (only.data?.items ?? []).map((s) => s.start)
  const startDate = (onlyIds && firstDate(onlyStarts)) || sim.data.now.slice(0, 10)
  const clearOnly = () => setSearch((p) => { p.delete('sessions'); return p })

  return (
    <div className="space-y-6">
      <PageHeader
        title={W.schedule}
        description="Every training session, coloured by how full it is. Click a session to see who is booked on it."
        actions={<Button onClick={() => setEditing('new')}>New session</Button>}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Select className="w-52" aria-label="Course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
            <option value="">All courses</option>
            {courses?.items.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
          <Select className="w-44" aria-label="Depot" value={depotId} onChange={(e) => setDepotId(e.target.value)}>
            <option value="">All depots</option>
            {depots.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
          {events.isFetching && <span className="self-center text-xs text-gray-600">Updating...</span>}
        </div>
        <Legend />
      </div>
      {onlyIds && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
          <p>
            {only.isError
              ? 'Could not find those sessions.'
              : <>Showing only the {onlyStarts.length} session{onlyStarts.length === 1 ? '' : 's'} changed by the approved plan
                {onlyStarts.length > 0 && <>, from {formatDate([...onlyStarts].sort()[0])} to {formatDate([...onlyStarts].sort().at(-1)!)}</>}.
                Use the arrows to see the following weeks.</>}
          </p>
          <span className="flex gap-3">
            <button type="button" onClick={() => window.history.back()} className="font-medium text-emerald-900 underline">Back</button>
            <button type="button" onClick={clearOnly} className="font-medium text-emerald-900 underline">Show every session</button>
          </span>
        </div>
      )}
      {events.isError && <ErrorState title="Could not load sessions" message={events.error.message} onRetry={() => events.refetch()} />}
      <Card>
        <CardBody className="calendar">
          <FullCalendar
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
            datesSet={(arg: DatesSetArg) => setRange({ start: naive(arg.start), end: naive(arg.end) })}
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

function EventBox({ arg }: { arg: EventContentArg }) {
  const s = arg.event.extendedProps.session as TrainingSession
  const level = arg.event.extendedProps.level as FillLevel
  const month = arg.view.type === 'dayGridMonth'
  return (
    <div className={cn('overflow-hidden px-1 text-xs leading-tight', month && 'flex w-full items-center gap-1')}>
      {month && <span className={cn('h-2 w-2 shrink-0 rounded-full', FILL_COLORS[level].dot)} />}
      <span className="font-medium">{arg.timeText}</span> <span className="truncate">{s.course_name}</span>
      {!month && (
        <div className="truncate opacity-80">
          {s.room_name} · {s.booked}/{s.capacity}
        </div>
      )}
    </div>
  )
}

function Legend() {
  return (
    <ul className="flex flex-wrap gap-3 text-xs text-gray-600" aria-label="Colour key">
      {(['low', 'medium', 'full', 'cancelled'] as const).map((l) => (
        <li key={l} className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm border" style={{ backgroundColor: FILL_COLORS[l].bg, borderColor: FILL_COLORS[l].border }} />
          {FILL_LABELS[l]}
        </li>
      ))}
    </ul>
  )
}
