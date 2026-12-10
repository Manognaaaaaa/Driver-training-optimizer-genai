import { useState, type FormEvent } from 'react'
import {
  Button,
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
  THead,
  TR,
  useToast,
} from '../../components/ui'
import { useDepots, useDetail, useList, useRemove, useSave, type Room } from '../../lib/resources'
import { UpcomingSessions } from './UpcomingSessions'
import { NoMatches, errorText, Facts, FilterChips, PAGE_SIZE, Section, Toolbar, useTableState } from './shared'
import { plainError } from '../../lib/plainErrors'

export function RoomsTab() {
  const t = useTableState({ sort: 'name', order: 'asc' })
  const { data, isPending, isError, error, refetch } = useList<Room>('rooms', t.params)
  const { data: depots = [] } = useDepots()
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<Room | 'new' | null>(null)

  return (
    <div>
      <Toolbar actions={<Button onClick={() => setEditing('new')}>Add room</Button>}>
        <SearchInput value={t.search} onChange={t.setSearch} placeholder="Search by name" />
      </Toolbar>
      <div className="mb-3">
        <FilterChips label="Depot" value={t.filters.depot_id as number | undefined} onChange={(v) => t.setFilter('depot_id', v)}
          options={depots.map((d) => ({ value: d.id, label: d.name }))} />
      </div>
      {isPending ? (
        <LoadingState message="Loading rooms..." />
      ) : isError ? (
        <ErrorState title="Could not load rooms" message={error.message} onRetry={() => refetch()} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <SortHeader field="name" sort={t.sort} onSort={t.setSort}>Name</SortHeader>
                <SortHeader field="depot" sort={t.sort} onSort={t.setSort}>Depot</SortHeader>
                <SortHeader field="capacity" sort={t.sort} onSort={t.setSort} className="text-right">Seats</SortHeader>
              </tr>
            </THead>
            <TBody>
              {data.items.map((r) => (
                <TR key={r.id} className="cursor-pointer" onClick={() => setOpenId(r.id)}>
                  <TD className="font-medium">{r.name}</TD>
                  <TD>{r.depot_name}</TD>
                  <TD className="text-right tabular-nums">{r.capacity}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.items.length === 0 && <NoMatches what="rooms" filtered={t.filtered} onClear={t.clear} otherwise="Restart the demo on Demo controls to load the starting data." />}
          <Pagination total={data.total} limit={PAGE_SIZE} offset={t.offset} onChange={t.setOffset} />
        </>
      )}
      <RoomDrawer id={openId} onClose={() => setOpenId(null)} onEdit={setEditing} />
      {editing && <RoomForm room={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function RoomDrawer({ id, onClose, onEdit }: { id: number | null; onClose: () => void; onEdit: (r: Room) => void }) {
  const toast = useToast()
  const { data: r, isPending, isError, error, refetch } = useDetail<Room>('rooms', id)
  const remove = useRemove('rooms')
  const [confirm, setConfirm] = useState(false)
  const doDelete = () =>
    r &&
    remove.mutate(r.id, {
      onSuccess: () => {
        toast.success(`${r.name} was deleted.`)
        onClose()
      },
      onError: (e) => toast.error(errorText(e)),
      onSettled: () => setConfirm(false),
    })

  return (
    <Drawer open={id !== null} onClose={onClose} title={r?.name ?? 'Room'} actions={r && <Button variant="secondary" size="sm" onClick={() => onEdit(r)}>Edit</Button>}>
      {isPending ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState title="Could not load this room" message={plainError(error)} onRetry={() => refetch()} />
      ) : (
        <>
          <Facts items={[['Depot', r.depot_name], ['Seats', r.capacity]]} />
          <UpcomingSessions filter={{ room_id: r.id }} show="course" />
          <Section title="Manage">
            <Button variant="danger" size="sm" onClick={() => setConfirm(true)}>Delete</Button>
            <p className="mt-2 text-xs text-gray-500">Rooms that have sessions cannot be deleted.</p>
          </Section>
          <ConfirmDialog open={confirm} title="Delete room?" message={`This removes ${r.name} for good.`} confirmLabel="Delete" busy={remove.isPending} onConfirm={doDelete} onCancel={() => setConfirm(false)} />
        </>
      )}
    </Drawer>
  )
}

function RoomForm({ room, onClose }: { room: Room | null; onClose: () => void }) {
  const toast = useToast()
  const { data: depots = [] } = useDepots()
  const save = useSave<{ name: string; depot_id: number; capacity: number }, Room>('rooms')
  const [form, setForm] = useState({ name: room?.name ?? '', depot_id: room?.depot_id ?? 0, capacity: room?.capacity ?? 12 })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate(
      { id: room?.id, body: { ...form, depot_id: form.depot_id || depots[0]?.id } },
      {
        onSuccess: (saved) => {
          toast.success(room ? `${saved.name} was updated.` : `${saved.name} was added.`)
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
      title={room ? `Edit ${room.name}` : 'New room'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="room-form" loading={save.isPending}>{save.isPending ? 'Saving...' : 'Save'}</Button>
        </>
      }
    >
      <form id="room-form" onSubmit={submit} className="space-y-4">
        <Field label="Name">
          <Input required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Depot">
          <Select value={form.depot_id || depots[0]?.id} onChange={(e) => setForm({ ...form, depot_id: Number(e.target.value) })}>
            {depots.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </Select>
        </Field>
        <Field label="Seats">
          <Input type="number" min={1} max={100} required value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} />
        </Field>
      </form>
    </Modal>
  )
}
