import { useState } from 'react'
import { SessionDrawer } from '../../components/sessions/SessionDrawer'
import { SessionForm } from '../../components/sessions/SessionForm'
import {
  Button,
  ErrorState,
  FillBar,
  Input,
  LoadingState,
  Pagination,
  SortHeader,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '../../components/ui'
import { formatDateTime } from '../../lib/format'
import { useAll, useList, type Course, type TrainingSession } from '../../lib/resources'
import { NoMatches, FilterChips, PAGE_SIZE, StatusBadge, Toolbar, useTableState } from './shared'

export function SessionsTab() {
  const t = useTableState({ sort: 'start', order: 'asc' })
  const { data: courses } = useAll<Course>('courses')
  const { data, isPending, isError, error, refetch } = useList<TrainingSession>('sessions', t.params)
  const [openId, setOpenId] = useState<number | null>(null)
  const [editing, setEditing] = useState<TrainingSession | 'new' | null>(null)

  return (
    <div>
      <Toolbar actions={<Button onClick={() => setEditing('new')}>Add session</Button>}>
        <label className="flex items-center gap-1 text-sm text-gray-600">
          From
          <Input type="date" className="w-40" value={String(t.filters.start ?? '').slice(0, 10)} onChange={(e) => t.setFilter('start', e.target.value ? `${e.target.value}T00:00:00` : undefined)} />
        </label>
        <label className="flex items-center gap-1 text-sm text-gray-600">
          to
          <Input type="date" className="w-40" value={String(t.filters.end ?? '').slice(0, 10)} onChange={(e) => t.setFilter('end', e.target.value ? `${e.target.value}T23:59:59` : undefined)} />
        </label>
      </Toolbar>
      <div className="mb-3 flex flex-wrap gap-x-6 gap-y-2">
        <FilterChips label="Course" value={t.filters.course_id as number | undefined} onChange={(v) => t.setFilter('course_id', v)}
          options={(courses?.items ?? []).map((c) => ({ value: c.id, label: c.name }))} />
        <FilterChips label="Status" value={t.filters.status as string | undefined} onChange={(v) => t.setFilter('status', v)}
          options={[{ value: 'scheduled', label: 'Scheduled' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }]} />
      </div>
      {isPending ? (
        <LoadingState message="Loading sessions..." />
      ) : isError ? (
        <ErrorState title="Could not load sessions" message={error.message} onRetry={() => refetch()} />
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <SortHeader field="start" sort={t.sort} onSort={t.setSort}>When</SortHeader>
                <SortHeader field="course" sort={t.sort} onSort={t.setSort}>Course</SortHeader>
                <SortHeader field="trainer" sort={t.sort} onSort={t.setSort}>Trainer</SortHeader>
                <SortHeader field="room" sort={t.sort} onSort={t.setSort}>Room</SortHeader>
                <TH className="w-48">Seats</TH>
                <SortHeader field="status" sort={t.sort} onSort={t.setSort}>Status</SortHeader>
              </tr>
            </THead>
            <TBody>
              {data.items.map((s) => (
                <TR key={s.id} className="cursor-pointer" onClick={() => setOpenId(s.id)}>
                  <TD className="whitespace-nowrap">{formatDateTime(s.start)}</TD>
                  <TD className="font-medium">{s.course_name}</TD>
                  <TD>{s.trainer_name}</TD>
                  <TD>{s.room_name}</TD>
                  <TD><FillBar booked={s.booked} capacity={s.capacity} status={s.status} /></TD>
                  <TD><StatusBadge status={s.status} /></TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.items.length === 0 && <NoMatches what="sessions" filtered={t.filtered} onClear={t.clear} otherwise="Restart the demo on Demo controls to load the starting data." />}
          <Pagination total={data.total} limit={PAGE_SIZE} offset={t.offset} onChange={t.setOffset} />
        </>
      )}
      <SessionDrawer id={openId} onClose={() => setOpenId(null)} onEdit={(s) => setEditing(s)} />
      {editing && <SessionForm session={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
