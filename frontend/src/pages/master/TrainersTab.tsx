import { useState, type FormEvent } from 'react'
import {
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
import { useAll, useDetail, useList, useRemove, useSave, type Course, type Trainer, type TrainerDetail } from '../../lib/resources'
import { UpcomingSessions } from './UpcomingSessions'
import { CourseDot } from '../../components/ui'
import { NoMatches, ActiveBadge, Avatar, errorText, Facts, FilterChips, PAGE_SIZE, Section, Toolbar, useTableState } from './shared'
import { plainError } from '../../lib/plainErrors'

function useCourseCodes() {
  const { data } = useAll<Course>('courses')
  const byId = new Map((data?.items ?? []).map((c) => [c.id, c]))
  return { courses: data?.items ?? [], byId }
}

export function TrainersTab() {
  const t = useTableState({ sort: 'name', order: 'asc' })
  const { data, isPending, isError, error, refetch } = useList<Trainer>('trainers', t.params)
  const { courses, byId } = useCourseCodes()
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Trainer | 'new' | null>(null)

  return (
    <div>
      <Toolbar actions={<Button onClick={() => setEditing('new')}>Add trainer</Button>}>
        <SearchInput value={t.search} onChange={t.setSearch} placeholder="Search by name" />
      </Toolbar>
      <div className="mb-3">
        <FilterChips label="Can teach" value={t.filters.course_id as number | undefined} onChange={(v) => t.setFilter('course_id', v)}
          options={courses.map((c) => ({ value: c.id, label: c.name }))} />
      </div>
      {isPending ? (
        <LoadingState message="Loading trainers..." />
      ) : isError ? (
        <ErrorState title="Could not load trainers" message={error.message} onRetry={() => refetch()} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <SortHeader field="name" sort={t.sort} onSort={t.setSort}>Name</SortHeader>
                <TH>Can teach</TH>
                <SortHeader field="max_sessions_per_week" sort={t.sort} onSort={t.setSort}>Sessions a week</SortHeader>
                <SortHeader field="is_active" sort={t.sort} onSort={t.setSort}>Status</SortHeader>
              </tr>
            </THead>
            <TBody>
              {data.items.map((tr) => (
                <TR key={tr.id} className="cursor-pointer" onClick={() => setOpenId(tr.id)}>
                  <TD><span className="flex items-center gap-3"><Avatar name={tr.name} /><span className="font-medium text-gray-900">{tr.name}</span></span></TD>
                  <TD>
                    <div className="flex flex-wrap gap-x-3 gap-y-1">
                      {tr.course_ids.map((id) => (
                        <span key={id} className="inline-flex items-center gap-1.5 text-xs text-gray-700"><CourseDot course={id} />{byId.get(id)?.name ?? 'Course'}</span>
                      ))}
                    </div>
                  </TD>
                  <TD className="tabular-nums">up to {tr.max_sessions_per_week}</TD>
                  <TD><ActiveBadge active={tr.is_active} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.items.length === 0 && <NoMatches what="trainers" filtered={t.filtered} onClear={t.clear} otherwise="Restart the demo on Demo controls to load the starting data." />}
          <Pagination total={data.total} limit={PAGE_SIZE} offset={t.offset} onChange={t.setOffset} />
        </>
      )}
      <TrainerDrawer id={openId} onClose={() => setOpenId(null)} onEdit={setEditing} />
      {editing && <TrainerForm trainer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function TrainerDrawer({ id, onClose, onEdit }: { id: number | null; onClose: () => void; onEdit: (t: Trainer) => void }) {
  const toast = useToast()
  const { byId } = useCourseCodes()
  const { data: t, isPending, isError, error, refetch } = useDetail<TrainerDetail>('trainers', id)
  const save = useSave<Partial<Trainer>>('trainers')
  const remove = useRemove('trainers')
  const [confirm, setConfirm] = useState<'deactivate' | 'delete' | null>(null)

  const toggle = () =>
    t &&
    save.mutate(
      { id: t.id, body: { is_active: !t.is_active } },
      {
        onSuccess: () => toast.success(t.is_active ? `${t.name} is now inactive.` : `${t.name} is active again.`),
        onError: (e) => toast.error(errorText(e)),
        onSettled: () => setConfirm(null),
      },
    )
  const doDelete = () =>
    t &&
    remove.mutate(t.id, {
      onSuccess: () => {
        toast.success(`${t.name} was deleted.`)
        onClose()
      },
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setConfirm(null),
    })

  return (
    <Drawer
      open={id !== null}
      onClose={onClose}
      title={t?.name ?? 'Trainer'}
      actions={t && <Button variant="secondary" size="sm" onClick={() => onEdit(t)}>Edit</Button>}
    >
      {isPending ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState title="Could not load this trainer" message={plainError(error)} onRetry={() => refetch()} />
      ) : (
        <>
          <Facts
            items={[
              ['Status', <ActiveBadge key="status" active={t.is_active} />],
              ['Sessions a week', `up to ${t.max_sessions_per_week}`],
              ['Qualified for', t.course_ids.map((c) => byId.get(c)?.name ?? c).join(', ') || 'None'],
            ]}
          />
          <UpcomingSessions filter={{ trainer_id: t.id }} show="course" />
          <Section title="Manage">
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => (t.is_active ? setConfirm('deactivate') : toggle())}>
                {t.is_active ? 'Deactivate' : 'Activate'}
              </Button>
              <Button variant="danger" size="sm" onClick={() => setConfirm('delete')}>Delete</Button>
            </div>
            <p className="mt-2 text-xs text-gray-500">Trainers with upcoming or past sessions cannot be deleted. Deactivate them instead.</p>
          </Section>
          <ConfirmDialog
            open={confirm === 'deactivate'}
            title="Deactivate trainer?"
            message={`${t.name} cannot be given new sessions. Their upcoming sessions stay until you move or cancel them.`}
            confirmLabel="Deactivate"
            busy={save.isPending}
            onConfirm={toggle}
            onCancel={() => setConfirm(null)}
          />
          <ConfirmDialog
            open={confirm === 'delete'}
            title="Delete trainer?"
            message={`This removes ${t.name} for good.`}
            confirmLabel="Delete"
            busy={remove.isPending}
            onConfirm={doDelete}
            onCancel={() => setConfirm(null)}
          />
        </>
      )}
    </Drawer>
  )
}

function TrainerForm({ trainer, onClose }: { trainer: Trainer | null; onClose: () => void }) {
  const toast = useToast()
  const { courses } = useCourseCodes()
  const save = useSave<Omit<Trainer, 'id'>, Trainer>('trainers')
  const [form, setForm] = useState({
    name: trainer?.name ?? '',
    max_sessions_per_week: trainer?.max_sessions_per_week ?? 5,
    is_active: trainer?.is_active ?? true,
    course_ids: trainer?.course_ids ?? [],
  })
  const toggleCourse = (id: number) =>
    setForm((f) => ({ ...f, course_ids: f.course_ids.includes(id) ? f.course_ids.filter((c) => c !== id) : [...f.course_ids, id] }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { id: trainer?.id, body: form },
      {
        onSuccess: (saved) => {
          toast.success(trainer ? `${saved.name} was updated.` : `${saved.name} was added.`)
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
      title={trainer ? `Edit ${trainer.name}` : 'New trainer'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="trainer-form" loading={save.isPending}>{save.isPending ? 'Saving...' : 'Save'}</Button>
        </>
      }
    >
      <form id="trainer-form" onSubmit={submit} className="space-y-3">
        <Field label="Full name">
          <Input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Most sessions a week">
          <Input type="number" min={1} max={15} required value={form.max_sessions_per_week} onChange={(e) => setForm({ ...form, max_sessions_per_week: Number(e.target.value) })} />
        </Field>
        <fieldset>
          <legend className="mb-1 text-xs font-medium text-gray-700">Qualified to teach</legend>
          <div className="grid grid-cols-2 gap-1">
            {courses.map((c) => (
              <Checkbox key={c.id} label={c.name} checked={form.course_ids.includes(c.id)} onChange={() => toggleCourse(c.id)} />
            ))}
          </div>
        </fieldset>
        <Checkbox label="Active" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
      </form>
    </Modal>
  )
}
