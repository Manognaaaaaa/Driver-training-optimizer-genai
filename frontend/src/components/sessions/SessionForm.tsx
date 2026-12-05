import { useState, type FormEvent } from 'react'
import { errorText } from '../../pages/master/shared'
import { toApiDateTime } from '../../lib/format'
import { useAll, useSave, type Course, type Room, type Trainer, type TrainingSession } from '../../lib/resources'
import { Button, Field, Input, Modal, Select, useToast } from '../ui'

const SLOT_HOURS = [9, 14, 18]

/** Create a session, or edit one. The server checks the slot grid, trainer and room rules. */
export function SessionForm({ session, initialDate, onClose }: { session: TrainingSession | null; initialDate?: string; onClose: () => void }) {
  const toast = useToast()
  const { data: courses } = useAll<Course>('courses')
  const { data: trainers } = useAll<Trainer>('trainers')
  const { data: rooms } = useAll<Room>('rooms')
  const save = useSave<Record<string, unknown>, TrainingSession>('sessions')

  const [form, setForm] = useState({
    course_id: session?.course_id ?? 0,
    trainer_id: session?.trainer_id ?? 0,
    room_id: session?.room_id ?? 0,
    date: session?.start.slice(0, 10) ?? initialDate ?? '',
    hour: session ? Number(session.start.slice(11, 13)) : 9,
    capacity: session ? String(session.capacity) : '',
  })
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))

  const qualified = (trainers?.items ?? []).filter((t) => t.is_active && t.course_ids.includes(form.course_id))
  const course = courses?.items.find((c) => c.id === form.course_id)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const body: Record<string, unknown> = {
      course_id: form.course_id,
      trainer_id: form.trainer_id,
      room_id: form.room_id,
      start: toApiDateTime(form.date, form.hour),
    }
    if (form.capacity) body.capacity = Number(form.capacity)
    save.mutate(
      { id: session?.id, body },
      {
        onSuccess: () => {
          toast.success(session ? 'The session was updated.' : 'The session was added.')
          onClose()
        },
        onError: (err) => toast.error(errorText(err)),
      },
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={session ? 'Edit session' : 'New session'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="session-form" disabled={save.isPending}>{save.isPending ? 'Saving...' : 'Save'}</Button>
        </>
      }
    >
      <form id="session-form" onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Course" className="col-span-2">
          <Select required value={form.course_id || ''} onChange={(e) => set({ course_id: Number(e.target.value), trainer_id: 0 })}>
            <option value="" disabled>Choose a course</option>
            {courses?.items.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.duration_hours} h)</option>
            ))}
          </Select>
        </Field>
        <Field label="Trainer" hint={form.course_id ? `${qualified.length} active trainers can teach this course.` : 'Choose a course first.'}>
          <Select required value={form.trainer_id || ''} onChange={(e) => set({ trainer_id: Number(e.target.value) })} disabled={!form.course_id}>
            <option value="" disabled>Choose a trainer</option>
            {qualified.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Room">
          <Select required value={form.room_id || ''} onChange={(e) => set({ room_id: Number(e.target.value) })}>
            <option value="" disabled>Choose a room</option>
            {rooms?.items.map((r) => (
              <option key={r.id} value={r.id}>{r.name} ({r.capacity} seats)</option>
            ))}
          </Select>
        </Field>
        <Field label="Date" hint="Sunday to Thursday, at least 48 hours from now.">
          <Input type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} />
        </Field>
        <Field label="Start time">
          <Select value={form.hour} onChange={(e) => set({ hour: Number(e.target.value) })}>
            {SLOT_HOURS.map((h) => (
              <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
            ))}
          </Select>
        </Field>
        <Field label="Seats" hint={course ? `Leave empty for ${course.default_capacity}, or fewer if the room is smaller.` : undefined}>
          <Input type="number" min={1} max={100} value={form.capacity} onChange={(e) => set({ capacity: e.target.value })} />
        </Field>
      </form>
    </Modal>
  )
}
