import { BadgeCheck, Building2, CalendarDays, Clock, GraduationCap } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import {
  Button,
  Callout,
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
  TH,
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
import { driverFormErrors, nextEmployeeCode } from '../../lib/people'
import { plainError, shouldDeactivateInstead } from '../../lib/plainErrors'
import { useSimState } from '../../lib/sim'
import { NoMatches, ActiveBadge, Avatar, Empty, errorText, FilterChips, PAGE_SIZE, Section, SHIFT_LABELS, ShiftPill, StatusBadge, Toolbar, useTableState } from './shared'

export function DriversTab() {
  const t = useTableState({ sort: 'name', order: 'asc' })
  const { data, isPending, isError, error, refetch } = useList<Driver>('drivers', t.params)
  const { data: depots = [] } = useDepots()
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Driver | 'new' | null>(null)
  const active = t.filters.active === undefined ? undefined : String(t.filters.active)

  // A new driver: show only them (search by the new code) and open their profile, so they are easy to find.
  const onSaved = (saved: Driver, isNew: boolean) => {
    if (isNew) {
      t.setSearch(saved.employee_code)
      setOpenId(saved.id)
    }
  }

  return (
    <div className="space-y-3">
      <Toolbar actions={<Button onClick={() => setEditing('new')}>Add driver</Button>}>
        <SearchInput value={t.search} onChange={t.setSearch} placeholder="Search by name or employee code" />
      </Toolbar>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <FilterChips label="Depot" value={t.filters.depot_id as number | undefined} onChange={(v) => t.setFilter('depot_id', v)}
          options={depots.map((d) => ({ value: d.id, label: d.name }))} />
        <FilterChips label="Shift" value={t.filters.shift as string | undefined} onChange={(v) => t.setFilter('shift', v)}
          options={Object.entries(SHIFT_LABELS).map(([value, label]) => ({ value, label }))} />
        <FilterChips label="Status" value={active} onChange={(v) => t.setFilter('active', v)}
          options={[{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }]} />
      </div>

      {isPending ? (
        <LoadingState message="Loading drivers..." />
      ) : isError ? (
        <ErrorState title="Could not load drivers" message={error.message} onRetry={() => refetch()} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <SortHeader field="name" sort={t.sort} onSort={t.setSort}>Driver</SortHeader>
                <SortHeader field="shift" sort={t.sort} onSort={t.setSort}>Shift</SortHeader>
                <SortHeader field="depot" sort={t.sort} onSort={t.setSort}>Depot</SortHeader>
                <SortHeader field="hire_date" sort={t.sort} onSort={t.setSort}>Hired</SortHeader>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {data.items.map((d) => (
                <TR key={d.id} className="cursor-pointer" onClick={() => setOpenId(d.id)}>
                  <TD>
                    <span className="flex items-center gap-3">
                      <Avatar name={d.name} />
                      <span><span className="block font-medium text-gray-900">{d.name}</span><span className="block font-mono text-xs text-gray-500">{d.employee_code}</span></span>
                    </span>
                  </TD>
                  <TD><ShiftPill shift={d.shift} /></TD>
                  <TD>{d.depot_name}</TD>
                  <TD className="whitespace-nowrap">{formatDate(d.hire_date)} {d.hire_date.slice(0, 4)}</TD>
                  <TD><ActiveBadge active={d.is_active} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.items.length === 0 && <NoMatches what="drivers" filtered={t.filtered} onClear={t.clear} otherwise="Restart the demo on Demo controls to load the starting data." />}
          <Pagination total={data.total} limit={PAGE_SIZE} offset={t.offset} onChange={t.setOffset} />
        </>
      )}

      <DriverDrawer id={openId} onClose={() => setOpenId(null)} onEdit={(d) => setEditing(d)} />
      {editing && <DriverForm driver={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={onSaved} />}
    </div>
  )
}

function DriverDrawer({ id, onClose, onEdit }: { id: number | null; onClose: () => void; onEdit: (d: Driver) => void }) {
  const toast = useToast()
  const { data: d, isPending, isError, error, refetch } = useDetail<DriverDetail>('drivers', id)
  const save = useSave<Partial<Driver>>('drivers')
  const remove = useRemove('drivers')
  const action = useAction('drivers')
  const [confirm, setConfirm] = useState<'deactivate' | 'delete' | null>(null)
  const [keep, setKeep] = useState(false)       // delete refused because of history: suggest deactivating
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
      onError: (e) => (shouldDeactivateInstead(e) ? setKeep(true) : toast.error(errorText(e))),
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
        <ErrorState title="Could not load this driver" message={plainError(error)} onRetry={() => refetch()} />
      ) : (
        <>
          <div className="flex items-center gap-3">
            <Avatar name={d.name} className="h-12 w-12 text-base" />
            <div className="space-y-1">
              <p className="font-mono text-xs text-gray-600">{d.employee_code}</p>
              <div className="flex flex-wrap gap-1.5"><ShiftPill shift={d.shift} /><ActiveBadge active={d.is_active} /></div>
            </div>
          </div>
          <ul className="space-y-2 text-sm text-gray-800">
            <li className="flex items-center gap-2"><Building2 className="h-4 w-4 text-gray-500" aria-hidden="true" />{d.depot_name} depot</li>
            <li className="flex items-center gap-2"><Clock className="h-4 w-4 text-gray-500" aria-hidden="true" />{SHIFT_LABELS[d.shift]} shift</li>
            <li className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-gray-500" aria-hidden="true" />Hired {formatDate(d.hire_date)} {d.hire_date.slice(0, 4)}</li>
            <li className="flex items-center gap-2" data-testid="courses-done">
              <GraduationCap className="h-4 w-4 text-gray-500" aria-hidden="true" />
              {doneCount(d)} course{doneCount(d) === 1 ? '' : 's'} done this year
            </li>
            <li className="flex items-center gap-2 text-gray-600"><BadgeCheck className="h-4 w-4 text-gray-500" aria-hidden="true" />Nationality: {d.nationality} <span className="text-xs">(HR record only, never sent to the AI)</span></li>
          </ul>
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
                <Button type="submit" variant="secondary" size="sm" loading={action.isPending}>
                  Add absence
                </Button>
              </div>
            </form>
          </Section>
          {keep && (
            <Callout tone="info" title={`${d.name} has training history, so the app keeps this record`}
              action={d.is_active && <Button size="sm" variant="secondary" onClick={() => { setKeep(false); setConfirm('deactivate') }}>Deactivate</Button>}>
              Deactivate instead: the driver stays in past results but can't be booked again.
            </Callout>
          )}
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
              Drivers with bookings or training history are kept for the records. Deactivate them instead, so they are not booked again.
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

/** Attended courses this year, counted from the profile's history. */
function doneCount(d: DriverDetail): number {
  return d.completed.filter((b) => b.status === 'attended').length
}

const EMPTY_DRIVER = { employee_code: '', name: '', nationality: '', shift: 'day' as Shift, depot_id: 0, hire_date: '', is_active: true }

const SHIFT_HELP: Record<Shift, string> = {
  day: 'Works 06:00 to 14:00, so can only attend afternoon or evening sessions.',
  night: "Works 22:00 to 06:00. Night shift drivers can't attend morning sessions.",
  rotating: 'Alternates day and night each week.',
}

function DriverForm({ driver, onClose, onSaved }: { driver: Driver | null; onClose: () => void; onSaved: (d: Driver, isNew: boolean) => void }) {
  const toast = useToast()
  const { data: depots = [] } = useDepots()
  const { data: sim } = useSimState()
  const today = sim?.now.slice(0, 10)
  const highest = useList<Driver>('drivers', { sort: 'employee_code', order: 'desc', limit: 1 }, driver === null)
  const suggested = nextEmployeeCode(highest.data?.items[0]?.employee_code)
  const save = useSave<typeof EMPTY_DRIVER, Driver>('drivers')
  const [form, setForm] = useState(() =>
    driver
      ? { employee_code: driver.employee_code, name: driver.name, nationality: driver.nationality, shift: driver.shift, depot_id: driver.depot_id, hire_date: driver.hire_date, is_active: driver.is_active }
      : { ...EMPTY_DRIVER, depot_id: depots[0]?.id ?? 0 },
  )
  const [tried, setTried] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  // A new driver gets the next free code and today's demo date until the user types their own.
  const values = driver ? form : { ...form, employee_code: form.employee_code || (highest.data ? suggested : ''), hire_date: form.hire_date || today || '' }
  const errors = driverFormErrors(values, today)
  const show = (k: keyof typeof errors) => (tried ? errors[k] : undefined)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (Object.keys(errors).length) return
    const body = { ...values, employee_code: values.employee_code.trim(), name: values.name.trim(), depot_id: values.depot_id || depots[0]?.id }
    save.mutate(
      { id: driver?.id, body },
      {
        onSuccess: (saved) => {
          toast.success(driver ? `${saved.name} was updated.` : `${saved.name} was added.`)
          onSaved(saved, driver === null)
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
      title={driver ? `Edit ${driver.name}` : 'Add a driver'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="driver-form" loading={save.isPending}>{save.isPending ? 'Saving...' : 'Save'}</Button>
        </>
      }
    >
      <form id="driver-form" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Full name" error={show('name')} hint="First and last name, as on their staff card.">
          <Input autoFocus maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Employee code" error={show('employee_code')} hint={driver ? 'Codes must be unique.' : `Suggested: ${suggested}. Codes must be unique.`}>
          <Input maxLength={20} value={values.employee_code} onChange={(e) => set({ employee_code: e.target.value })} className="font-mono" />
        </Field>
        <Field label="Depot" hint="Where the driver is based. Sessions at other depots are still possible.">
          <Select value={form.depot_id || depots[0]?.id} onChange={(e) => set({ depot_id: Number(e.target.value) })}>
            {depots.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Shift" hint={SHIFT_HELP[form.shift]}>
          <Select value={form.shift} onChange={(e) => set({ shift: e.target.value as Shift })}>
            {Object.entries(SHIFT_LABELS).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </Select>
        </Field>
        <Field label="Hire date" error={show('hire_date')} hint={driver ? undefined : 'Set to today (demo date). Change it if they started earlier.'}>
          <Input type="date" value={values.hire_date} max={today} onChange={(e) => set({ hire_date: e.target.value })} />
        </Field>
        <Field label="Nationality" error={show('nationality')} hint="HR record only. Never sent to the AI.">
          <Input maxLength={60} value={form.nationality} onChange={(e) => set({ nationality: e.target.value })} />
        </Field>
        {driver && <Checkbox label="Active (can be booked on sessions)" checked={form.is_active} onChange={(e) => set({ is_active: e.target.checked })} />}
      </form>
    </Modal>
  )
}
