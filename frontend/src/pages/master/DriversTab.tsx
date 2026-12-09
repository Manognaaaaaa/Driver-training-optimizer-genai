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
  Select,
  SortHeader,
  Table,
  TBody,
  TD,
  TR,
  THead,
  useToast,
} from '../../components/ui'
import { formatDate, formatDateRange, formatDateTime } from '../../lib/format'
import {
  useAction,
  useDepots,
  useDetail,
  useList,
  useRemove,
  useSave,
  type Driver,
  type DriverDetail,
  type Shift,
} from '../../lib/resources'
import { ActiveBadge, Empty, errorText, Facts, PAGE_SIZE, Section, SHIFT_LABELS, StatusBadge, Toolbar, useTableState } from './shared'

export function DriversTab() {
  const t = useTableState({ sort: 'employee_code', order: 'asc' })
  const { data, isPending, isError, error, refetch } = useList<Driver>('drivers', t.params)
  const { data: depots = [] } = useDepots()
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Driver | 'new' | null>(null)

  return (
    <div>
      <Toolbar actions={<Button onClick={() => setEditing('new')}>New driver</Button>}>
        <SearchInput value={t.search} onChange={t.setSearch} placeholder="Search by name or employee code" />
        <Select className="w-40" aria-label="Depot" value={String(t.filters.depot_id ?? '')} onChange={(e) => t.setFilter('depot_id', e.target.value || undefined)}>
          <option value="">All depots</option>
          {depots.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
        <Select className="w-36" aria-label="Shift" value={String(t.filters.shift ?? '')} onChange={(e) => t.setFilter('shift', e.target.value || undefined)}>
          <option value="">All shifts</option>
          {Object.entries(SHIFT_LABELS).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
        <Select className="w-36" aria-label="Status" value={String(t.filters.active ?? '')} onChange={(e) => t.setFilter('active', e.target.value || undefined)}>
          <option value="">Any status</option>
          <option value="true">Active</option>
          <option value="false">Inactive</option>
        </Select>
      </Toolbar>

      {isPending ? (
        <LoadingState message="Loading drivers..." />
      ) : isError ? (
        <ErrorState title="Could not load drivers" message={error.message} onRetry={() => refetch()} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <SortHeader field="employee_code" sort={t.sort} onSort={t.setSort}>Code</SortHeader>
                <SortHeader field="name" sort={t.sort} onSort={t.setSort}>Name</SortHeader>
                <SortHeader field="depot" sort={t.sort} onSort={t.setSort}>Depot</SortHeader>
                <SortHeader field="shift" sort={t.sort} onSort={t.setSort}>Shift</SortHeader>
                <SortHeader field="hire_date" sort={t.sort} onSort={t.setSort}>Hired</SortHeader>
                <SortHeader field="is_active" sort={t.sort} onSort={t.setSort}>Status</SortHeader>
              </tr>
            </THead>
            <TBody>
              {data.items.map((d) => (
                <TR key={d.id} className="cursor-pointer" onClick={() => setOpenId(d.id)}>
                  <TD className="font-mono text-xs">{d.employee_code}</TD>
                  <TD className="font-medium">{d.name}</TD>
                  <TD>{d.depot_name}</TD>
                  <TD>{SHIFT_LABELS[d.shift]}</TD>
                  <TD className="whitespace-nowrap">{formatDate(d.hire_date)} {d.hire_date.slice(0, 4)}</TD>
                  <TD><ActiveBadge active={d.is_active} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.items.length === 0 && <p className="py-6 text-center text-sm text-gray-500">No drivers match.</p>}
          <Pagination total={data.total} limit={PAGE_SIZE} offset={t.offset} onChange={t.setOffset} />
        </>
      )}

      <DriverDrawer id={openId} onClose={() => setOpenId(null)} onEdit={(d) => setEditing(d)} />
      {editing && <DriverForm driver={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function DriverDrawer({ id, onClose, onEdit }: { id: number | null; onClose: () => void; onEdit: (d: Driver) => void }) {
  const toast = useToast()
  const { data: d, isPending, isError, error } = useDetail<DriverDetail>('drivers', id)
  const save = useSave<Partial<Driver>>('drivers')
  const remove = useRemove('drivers')
  const action = useAction('drivers')
  const [confirm, setConfirm] = useState<'deactivate' | 'delete' | null>(null)
  const [absence, setAbsence] = useState({ start_date: '', end_date: '', reason: '' })

  const toggleActive = () => {
    if (!d) return
    save.mutate(
      { id: d.id, body: { is_active: !d.is_active } },
      {
        onSuccess: () => toast.success(d.is_active ? `${d.name} is now inactive.` : `${d.name} is active again.`),
        onError: (e) => toast.error(errorText(e)),
        onSettled: () => setConfirm(null),
      },
    )
  }
  const doDelete = () => {
    if (!d) return
    remove.mutate(d.id, {
      onSuccess: () => {
        toast.success(`${d.name} was deleted.`)
        onClose()
      },
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setConfirm(null),
    })
  }
  const addAbsence = (e: FormEvent) => {
    e.preventDefault()
    if (!d) return
    action.mutate(
      { method: 'POST', path: `/api/drivers/${d.id}/absences`, body: { ...absence, end_date: absence.end_date || absence.start_date } },
      {
        onSuccess: () => {
          toast.success('Absence added.')
          setAbsence({ start_date: '', end_date: '', reason: '' })
        },
        onError: (err) => toast.error(errorText(err)),
      },
    )
  }
  const removeAbsence = (absenceId: number) =>
    d &&
    action.mutate(
      { method: 'DELETE', path: `/api/drivers/${d.id}/absences/${absenceId}` },
      { onSuccess: () => toast.success('Absence removed.'), onError: (err) => toast.error(errorText(err)) },
    )

  return (
    <Drawer
      open={id !== null}
      onClose={onClose}
      title={d ? d.name : 'Driver'}
      subtitle={d ? `${d.employee_code} · ${d.depot_name} · ${SHIFT_LABELS[d.shift]} shift` : undefined}
      actions={
        d && (
          <Button variant="secondary" size="sm" onClick={() => onEdit(d)}>
            Edit
          </Button>
        )
      }
    >
      {isPending ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState message={error.message} />
      ) : (
        <>
          <Facts
            items={[
              ['Employee code', <span key="code" className="font-mono">{d.employee_code}</span>],
              ['Status', <ActiveBadge key="status" active={d.is_active} />],
              ['Depot', d.depot_name],
              ['Shift', SHIFT_LABELS[d.shift]],
              ['Hired', `${formatDate(d.hire_date)} ${d.hire_date.slice(0, 4)}`],
              ['Nationality', d.nationality],
            ]}
          />
          {d.note && (
            <Section title="Supervisor note">
              <p className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">{d.note}</p>
              <p className="mt-1 text-xs text-gray-500">Sample note written by AI for a driver with this shift, depot and length of service.</p>
            </Section>
          )}
          <Section title={`Upcoming bookings (${d.upcoming.length})`}>
            {d.upcoming.length === 0 ? (
              <Empty text="No upcoming bookings." />
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {d.upcoming.map((b) => (
                  <li key={b.enrollment_id} className="flex justify-between py-1.5">
                    <span>{b.course_name}</span>
                    <span className="text-gray-600">{formatDateTime(b.start)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={`Completed courses (${d.completed.length})`}>
            {d.completed.length === 0 ? (
              <Empty text="No completed courses yet." />
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {d.completed.map((b) => (
                  <li key={b.enrollment_id} className="flex justify-between py-1.5">
                    <span>{b.course_name}</span>
                    <span className="flex items-center gap-2 text-gray-600">
                      {formatDate(b.start)} <StatusBadge status={b.status} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title={`Absences (${d.absences.length})`}>
            {d.absences.length > 0 && (
              <ul className="mb-3 divide-y divide-gray-100 text-sm">
                {d.absences.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-1.5">
                    <span>
                      <span className="font-medium">{formatDateRange(a.start_date, a.end_date)}</span>
                      <span className="text-gray-600"> · {a.reason}</span>
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => removeAbsence(a.id)}>
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={addAbsence} className="grid grid-cols-2 gap-2">
              <Field label="From">
                <Input type="date" required value={absence.start_date} onChange={(e) => setAbsence({ ...absence, start_date: e.target.value })} />
              </Field>
              <Field label="To (optional)">
                <Input type="date" value={absence.end_date} onChange={(e) => setAbsence({ ...absence, end_date: e.target.value })} />
              </Field>
              <Field label="Reason" className="col-span-2">
                <Input required maxLength={255} value={absence.reason} onChange={(e) => setAbsence({ ...absence, reason: e.target.value })} />
              </Field>
              <div className="col-span-2">
                <Button type="submit" variant="secondary" size="sm" disabled={action.isPending}>
                  Add absence
                </Button>
              </div>
            </form>
          </Section>
          <Section title="Manage">
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => (d.is_active ? setConfirm('deactivate') : toggleActive())}>
                {d.is_active ? 'Deactivate' : 'Activate'}
              </Button>
              <Button variant="danger" size="sm" onClick={() => setConfirm('delete')}>
                Delete
              </Button>
            </div>
            <p className="mt-2 text-xs text-gray-500">
              Drivers with bookings or training history cannot be deleted. Deactivate them instead, so they are not booked again.
            </p>
          </Section>
          <ConfirmDialog
            open={confirm === 'deactivate'}
            title="Deactivate driver?"
            message={`${d.name} will no longer be booked on new sessions. Existing bookings stay until you cancel them.`}
            confirmLabel="Deactivate"
            busy={save.isPending}
            onConfirm={toggleActive}
            onCancel={() => setConfirm(null)}
          />
          <ConfirmDialog
            open={confirm === 'delete'}
            title="Delete driver?"
            message={`This removes ${d.name} for good. It only works for drivers with no bookings or history.`}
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

const EMPTY_DRIVER = { employee_code: '', name: '', nationality: '', shift: 'day' as Shift, depot_id: 0, hire_date: '', is_active: true }

function DriverForm({ driver, onClose }: { driver: Driver | null; onClose: () => void }) {
  const toast = useToast()
  const { data: depots = [] } = useDepots()
  const save = useSave<typeof EMPTY_DRIVER, Driver>('drivers')
  const [form, setForm] = useState(() =>
    driver
      ? { employee_code: driver.employee_code, name: driver.name, nationality: driver.nationality, shift: driver.shift, depot_id: driver.depot_id, hire_date: driver.hire_date, is_active: driver.is_active }
      : { ...EMPTY_DRIVER, depot_id: depots[0]?.id ?? 0 },
  )
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const body = { ...form, depot_id: form.depot_id || depots[0]?.id }
    save.mutate(
      { id: driver?.id, body },
      {
        onSuccess: (saved) => {
          toast.success(driver ? `${saved.name} was updated.` : `${saved.name} was added.`)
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
      title={driver ? `Edit ${driver.name}` : 'New driver'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="driver-form" disabled={save.isPending}>{save.isPending ? 'Saving...' : 'Save'}</Button>
        </>
      }
    >
      <form id="driver-form" onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Employee code">
          <Input required maxLength={20} value={form.employee_code} onChange={(e) => set({ employee_code: e.target.value })} />
        </Field>
        <Field label="Full name">
          <Input required maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Depot">
          <Select value={form.depot_id || depots[0]?.id} onChange={(e) => set({ depot_id: Number(e.target.value) })}>
            {depots.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Shift">
          <Select value={form.shift} onChange={(e) => set({ shift: e.target.value as Shift })}>
            {Object.entries(SHIFT_LABELS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </Select>
        </Field>
        <Field label="Hire date">
          <Input type="date" required value={form.hire_date} onChange={(e) => set({ hire_date: e.target.value })} />
        </Field>
        <Field label="Nationality" hint="HR record only. Never sent to the AI.">
          <Input required maxLength={60} value={form.nationality} onChange={(e) => set({ nationality: e.target.value })} />
        </Field>
        <div className="col-span-2">
          <Checkbox label="Active" checked={form.is_active} onChange={(e) => set({ is_active: e.target.checked })} />
        </div>
      </form>
    </Modal>
  )
}
