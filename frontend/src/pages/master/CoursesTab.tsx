import { useState, type FormEvent } from 'react'
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Drawer,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  Pagination,
  SearchInput,
  SortHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  useToast,
} from '../../components/ui'
import { formatNumber } from '../../lib/format'
import { useDetail, useList, useRemove, useSave, type Course } from '../../lib/resources'
import { UpcomingSessions } from './UpcomingSessions'
import { NoMatches, errorText, Facts, PAGE_SIZE, Section, Toolbar, useTableState } from './shared'
import { plainError } from '../../lib/plainErrors'

export function CoursesTab() {
  const t = useTableState({ sort: 'name', order: 'asc' })
  const { data, isPending, isError, error, refetch } = useList<Course>('courses', t.params)
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Course | 'new' | null>(null)

  return (
    <div>
      <Toolbar actions={<Button onClick={() => setEditing('new')}>Add course</Button>}>
        <SearchInput value={t.search} onChange={t.setSearch} placeholder="Search by name or code" />
      </Toolbar>
      {isPending ? (
        <LoadingState message="Loading courses..." />
      ) : isError ? (
        <ErrorState title="Could not load courses" message={error.message} onRetry={() => refetch()} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <SortHeader field="code" sort={t.sort} onSort={t.setSort}>Code</SortHeader>
                <SortHeader field="name" sort={t.sort} onSort={t.setSort}>Name</SortHeader>
                <SortHeader field="duration_hours" sort={t.sort} onSort={t.setSort} className="text-right">Hours</SortHeader>
                <SortHeader field="default_capacity" sort={t.sort} onSort={t.setSort} className="text-right">Seats</SortHeader>
                <SortHeader field="target" sort={t.sort} onSort={t.setSort} className="text-right">Target this year</SortHeader>
                <TH>Type</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((c) => (
                <TR key={c.id} className="cursor-pointer" onClick={() => setOpenId(c.id)}>
                  <TD className="font-mono text-xs">{c.code}</TD>
                  <TD className="font-medium">{c.name}</TD>
                  <TD className="text-right tabular-nums">{c.duration_hours}</TD>
                  <TD className="text-right tabular-nums">{c.default_capacity}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(c.target)}</TD>
                  <TD>{c.is_mandatory ? <Badge>Mandatory</Badge> : <Badge>Optional</Badge>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.items.length === 0 && <NoMatches what="courses" filtered={t.filtered} onClear={t.clear} otherwise="Restart the demo on Demo controls to load the starting data." />}
          <Pagination total={data.total} limit={PAGE_SIZE} offset={t.offset} onChange={t.setOffset} />
        </>
      )}
      <CourseDrawer id={openId} onClose={() => setOpenId(null)} onEdit={setEditing} />
      {editing && <CourseForm course={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function CourseDrawer({ id, onClose, onEdit }: { id: number | null; onClose: () => void; onEdit: (c: Course) => void }) {
  const toast = useToast()
  const { data: c, isPending, isError, error, refetch } = useDetail<Course>('courses', id)
  const remove = useRemove('courses')
  const [confirm, setConfirm] = useState(false)
  const doDelete = () =>
    c &&
    remove.mutate(c.id, {
      onSuccess: () => {
        toast.success(`${c.name} was deleted.`)
        onClose()
      },
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setConfirm(false),
    })

  return (
    <Drawer open={id !== null} onClose={onClose} title={c?.name ?? 'Course'} subtitle={c?.code} actions={c && <Button variant="secondary" size="sm" onClick={() => onEdit(c)}>Edit</Button>}>
      {isPending ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState title="Could not load this course" message={plainError(error)} onRetry={() => refetch()} />
      ) : (
        <>
          <Facts
            items={[
              ['Length', `${c.duration_hours} hours`],
              ['Seats per session', c.default_capacity],
              ['Target this year', formatNumber(c.target)],
              ['Type', c.is_mandatory ? 'Mandatory' : 'Optional'],
            ]}
          />
          <UpcomingSessions filter={{ course_id: c.id }} show="room" />
          <Section title="Manage">
            <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>Delete</Button>
            <p className="mt-2 text-xs text-gray-500">Courses that have sessions cannot be deleted.</p>
          </Section>
          <ConfirmDialog open={confirm} title="Delete course?" message={`This removes ${c.name} and its target for good.`} confirmLabel="Delete" busy={remove.isPending} onConfirm={doDelete} onCancel={() => setConfirm(false)} />
        </>
      )}
    </Drawer>
  )
}

function CourseForm({ course, onClose }: { course: Course | null; onClose: () => void }) {
  const toast = useToast()
  const save = useSave<Omit<Course, 'id'>, Course>('courses')
  const [form, setForm] = useState<Omit<Course, 'id'>>({
    code: course?.code ?? '',
    name: course?.name ?? '',
    duration_hours: course?.duration_hours ?? 4,
    default_capacity: course?.default_capacity ?? 12,
    is_mandatory: course?.is_mandatory ?? false,
    target: course?.target ?? 0,
  })
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { id: course?.id, body: form },
      {
        onSuccess: (saved) => {
          toast.success(course ? `${saved.name} was updated.` : `${saved.name} was added.`)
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
      title={course ? `Edit ${course.name}` : 'New course'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="course-form" loading={save.isPending}>{save.isPending ? 'Saving...' : 'Save'}</Button>
        </>
      }
    >
      <form id="course-form" onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Code">
          <Input required maxLength={20} value={form.code} onChange={(e) => set({ code: e.target.value })} />
        </Field>
        <Field label="Name">
          <Input required maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Length (hours)">
          <Input type="number" min={1} max={8} required value={form.duration_hours} onChange={(e) => set({ duration_hours: Number(e.target.value) })} />
        </Field>
        <Field label="Seats per session">
          <Input type="number" min={1} max={100} required value={form.default_capacity} onChange={(e) => set({ default_capacity: Number(e.target.value) })} />
        </Field>
        <Field label="Completions target this year">
          <Input type="number" min={0} required value={form.target} onChange={(e) => set({ target: Number(e.target.value) })} />
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox label="Mandatory" checked={form.is_mandatory} onChange={(e) => set({ is_mandatory: e.target.checked })} />
        </div>
      </form>
    </Modal>
  )
}
