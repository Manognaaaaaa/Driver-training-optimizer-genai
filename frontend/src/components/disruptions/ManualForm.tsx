import { useState, type FormEvent } from 'react'
import { useManual, type Disruption, type ManualInput, type TimeOfDay } from '../../lib/disruptions'
import { formatDateTime } from '../../lib/format'
import { useAll, useList, type Driver, type Room, type Trainer, type TrainingSession } from '../../lib/resources'
import { useSimState } from '../../lib/sim'
import { reportSavedToast } from '../../lib/toasts'
import { Button, ErrorState, Field, Input, Select, useToast } from '../ui'
import { plainError } from '../../lib/plainErrors'

type Kind = ManualInput['event_type']

const KINDS: { id: Kind; label: string }[] = [
  { id: 'trainer_absent', label: 'A trainer is away' },
  { id: 'room_closed', label: 'A room is closed' },
  { id: 'session_cancelled', label: 'A session is cancelled' },
  { id: 'driver_absent', label: 'A driver is away' },
]

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The structured form: pick the record and the dates. It shows the same preview as a typed message. */
export function ManualForm({ onCreated }: { onCreated: (d: Disruption) => void }) {
  const sim = useSimState()
  const today = sim.data?.now.slice(0, 10) ?? ''
  const [kind, setKind] = useState<Kind>('trainer_absent')
  const [record, setRecord] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [time, setTime] = useState<TimeOfDay | ''>('')
  const [note, setNote] = useState('')
  const [search, setSearch] = useState('')
  const manual = useManual()
  const toast = useToast()

  const trainers = useAll<Trainer>('trainers')
  const rooms = useAll<Room>('rooms')
  const drivers = useList<Driver>('drivers', { search, active: true, limit: 20 }, kind === 'driver_absent' && search.length >= 2)
  const sessions = useList<TrainingSession>('sessions', {
    status: 'scheduled', start: sim.data?.now, end: today ? `${addDays(today, 28)}T00:00:00` : undefined, limit: 200, sort: 'start',
  }, kind === 'session_cancelled' && !!today)

  const first = start || (today ? addDays(today, 2) : '')
  const ready = record !== '' && (kind === 'session_cancelled' || first !== '')

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const id = Number(record)
    const body: ManualInput = { event_type: kind, note: note || undefined }
    if (kind === 'session_cancelled') body.session_id = id
    else {
      if (kind === 'trainer_absent') body.trainer_id = id
      if (kind === 'room_closed') body.room_id = id
      if (kind === 'driver_absent') body.driver_id = id
      body.start_date = first
      body.end_date = end || first
      if (time) body.time_of_day = time
    }
    manual.mutate(body, { onSuccess: (d) => { toast.success(reportSavedToast(d.events.length)); onCreated(d) } })
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <Field label="What happened">
        <Select value={kind} onChange={(e) => { setKind(e.target.value as Kind); setRecord('') }}>
          {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </Select>
      </Field>

      {kind === 'trainer_absent' && (
        <Field label="Trainer">
          <Select value={record} onChange={(e) => setRecord(e.target.value)}>
            <option value="">Pick a trainer</option>
            {trainers.data?.items.filter((t) => t.is_active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
      )}
      {kind === 'room_closed' && (
        <Field label="Room">
          <Select value={record} onChange={(e) => setRecord(e.target.value)}>
            <option value="">Pick a room</option>
            {rooms.data?.items.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </Select>
        </Field>
      )}
      {kind === 'driver_absent' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Find the driver" hint="Type at least 2 letters of the name or employee code.">
            <Input value={search} onChange={(e) => { setSearch(e.target.value); setRecord('') }} placeholder="Name or code" />
          </Field>
          <Field label="Driver">
            <Select value={record} onChange={(e) => setRecord(e.target.value)} disabled={!drivers.data?.items.length}>
              <option value="">{search.length < 2 ? 'Search first' : drivers.data?.items.length ? 'Pick a driver' : 'No match'}</option>
              {drivers.data?.items.map((d) => (
                <option key={d.id} value={d.id}>{d.name} ({d.employee_code}, {d.depot_name}, {d.shift} shift)</option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {kind === 'session_cancelled' && (
        <Field label="Session" hint="Scheduled sessions in the next 4 weeks.">
          <Select value={record} onChange={(e) => setRecord(e.target.value)}>
            <option value="">Pick a session</option>
            {sessions.data?.items.map((s) => (
              <option key={s.id} value={s.id}>{s.course_name}, {formatDateTime(s.start)}, {s.trainer_name}, {s.room_name} ({s.booked} booked)</option>
            ))}
          </Select>
        </Field>
      )}

      {kind !== 'session_cancelled' && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="First day">
            <Input type="date" value={first} min={today} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Last day" hint="Leave empty for one day.">
            <Input type="date" value={end} min={first} onChange={(e) => setEnd(e.target.value)} />
          </Field>
          {kind !== 'driver_absent' && (
            <Field label="Part of the day">
              <Select value={time} onChange={(e) => setTime(e.target.value as TimeOfDay | '')}>
                <option value="">Whole day</option>
                <option value="morning">Morning (09:00)</option>
                <option value="afternoon">Afternoon (14:00)</option>
                <option value="evening">Evening (18:00)</option>
              </Select>
            </Field>
          )}
        </div>
      )}

      <Field label="Reason (optional)">
        <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="For example: sick, air conditioning repair" />
      </Field>
      {manual.isError && <ErrorState title="Could not check this" message={plainError(manual.error)} />}
      <Button type="submit" disabled={!ready} loading={manual.isPending}>{manual.isPending ? 'Checking...' : 'Check what changes'}</Button>
    </form>
  )
}
