import { List, Table2, type LucideIcon } from 'lucide-react'
import { Fragment, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ActivityTimeline } from '../components/audit/ActivityTimeline'
import { KeyValues } from '../components/audit/KeyValues'
import { RunStepsDrawer } from '../components/audit/RunStepsDrawer'
import { PageHeader } from '../components/PageHeader'
import {
  Badge, Card, CardBody, ErrorState, Field, Input, LoadingState, Pagination, Select, Table, TBody, TD, TH, THead, TR, cn, EmptyState } from '../components/ui'
import {
  KIND_LABEL, KIND_ORDER, WHO_LABEL, WHO_ORDER, actorFilter, filterRows, toTimeline, type Kind, type Who,
} from '../lib/activityTimeline'
import { csvUrl, entityLink, flattenDetails, groupRuns, useAudit, useAuditFacets, type AuditFilters, type AuditRow } from '../lib/audit'
import { formatWhen } from '../lib/format'
import { useSimState } from '../lib/sim'
import { useAlerts } from '../lib/tracking'
import { W, actionLabel, actorLabel, thingLabel } from '../lib/wording'

const LABEL = { actor: actorLabel, action: actionLabel, entity_type: (v: string) => thingLabel(v) }

const PAGE_SIZE = 50
/** The timeline reads more rows at once: repeats collapse, so 200 rows are often a few dozen lines. */
const TIMELINE_SIZE = 200

const VIEWS: { key: 'timeline' | 'table'; label: string; icon: LucideIcon }[] = [
  { key: 'timeline', label: 'Timeline', icon: List },
  { key: 'table', label: 'Table view', icon: Table2 },
]

type Patch = Record<string, string | null>

export default function AuditLogPage() {
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'table' ? 'table' : 'timeline'
  const runId = params.get('run') ? Number(params.get('run')) : null
  const set = (patch: Patch) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }
  const onRun = (id: number | null) => set({ run: id === null ? null : String(id) })

  return (
    <div className="space-y-6">
      <PageHeader
        title={W.activity}
        description="Everything that happened in the demo year, newest first: what you did, what the AI did, what the app did by itself and what the demo clock moved on."
      />
      <div className="inline-flex rounded-lg bg-gray-100 p-1" role="group" aria-label="Show activity as">
        {VIEWS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => set({ view: key === 'table' ? 'table' : null, offset: null })}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-small font-medium transition-colors focus-visible:outline-2 focus-visible:outline-brand-600',
              view === key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
      {view === 'table' ? <TableView params={params} set={set} onRun={onRun} /> : <TimelineView params={params} set={set} onRun={onRun} />}
      <RunStepsDrawer runId={runId} onClose={() => onRun(null)} />
    </div>
  )
}

// ---- timeline ----------------------------------------------------------------------------------------

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'rounded-full px-3 py-1 text-small font-medium ring-1 ring-inset transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
        on ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50',
      )}
    >
      {children}
    </button>
  )
}

function ChipRow<T extends string>({ label, values, names, value, onChange }: {
  label: string
  values: readonly T[]
  names: Record<T, string>
  value: T | null
  onChange: (v: T | null) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="w-12 text-xs font-medium uppercase tracking-wide text-gray-600">{label}</span>
      <Chip on={value === null} onClick={() => onChange(null)}>All</Chip>
      {values.map((v) => <Chip key={v} on={value === v} onClick={() => onChange(value === v ? null : v)}>{names[v]}</Chip>)}
    </div>
  )
}

function TimelineView({ params, set, onRun }: { params: URLSearchParams; set: (p: Patch) => void; onRun: (id: number | null) => void }) {
  const whoParam = params.get('who')
  const kindParam = params.get('type')
  const who = (WHO_ORDER as readonly string[]).includes(whoParam ?? '') ? (whoParam as Who) : null
  const kind = (KIND_ORDER as readonly string[]).includes(kindParam ?? '') ? (kindParam as Kind) : null
  const offset = Number(params.get('offset') ?? 0)
  const sim = useSimState()
  const alerts = useAlerts({ limit: 50 })
  const list = useAudit({ actor: actorFilter(who) }, TIMELINE_SIZE, offset)
  const courseByAlert = new Map((alerts.data?.items ?? []).map((a) => [a.id, a.course_name]))
  const now = sim.data?.now ?? ''

  return (
    <>
      <div className="space-y-2">
        <ChipRow label="Who" values={WHO_ORDER} names={WHO_LABEL} value={who} onChange={(v) => set({ who: v, offset: null })} />
        <ChipRow label="What" values={KIND_ORDER} names={KIND_LABEL} value={kind}
          onChange={(v) => set({ type: v, offset: null })} />
      </div>
      {list.isPending ? (
        <LoadingState message="Loading the activity history..." />
      ) : list.isError ? (
        <ErrorState title="Could not load the activity history" message={list.error.message} onRetry={() => list.refetch()} />
      ) : (
        <TimelineBody rows={filterRows(list.data.items, who, kind)} now={now} courseByAlert={courseByAlert} onRun={onRun}
          total={list.data.total} offset={offset} setOffset={(o) => set({ offset: o ? String(o) : null })} />
      )}
    </>
  )
}

function TimelineBody({ rows, now, courseByAlert, onRun, total, offset, setOffset }: {
  rows: AuditRow[]
  now: string
  courseByAlert: Map<number, string>
  onRun: (id: number | null) => void
  total: number
  offset: number
  setOffset: (o: number) => void
}) {
  const days = toTimeline(rows, now, courseByAlert)
  return (
    <div className="space-y-4">
      {days.length === 0
        ? <p className="rounded-xl bg-white py-8 text-center text-small text-gray-500 shadow-card ring-1 ring-gray-900/5">Nothing like this happened in this stretch of the year.</p>
        : <ActivityTimeline days={days} onRun={onRun} />}
      <Pagination total={total} limit={TIMELINE_SIZE} offset={offset} onChange={setOffset} />
    </div>
  )
}

// ---- table -------------------------------------------------------------------------------------------

function TableView({ params, set, onRun }: { params: URLSearchParams; set: (p: Patch) => void; onRun: (id: number | null) => void }) {
  const filters: AuditFilters = {
    actor: params.get('actor') ?? '', action: params.get('action') ?? '', entity_type: params.get('entity_type') ?? '',
    from: params.get('from') ?? '', to: params.get('to') ?? '',
  }
  const offset = Number(params.get('offset') ?? 0)
  const [open, setOpen] = useState<number | null>(null)
  const [groups, setGroups] = useState<Set<number>>(new Set())
  const facets = useAuditFacets()
  const list = useAudit(filters, PAGE_SIZE, offset)

  const select = (key: 'actor' | 'action' | 'entity_type', label: string, values: string[] | undefined, width = 'w-44') => (
    <Field label={label}>
      <Select className={width} value={filters[key]} onChange={(e) => set({ [key]: e.target.value, offset: null })}>
        <option value="">Any</option>
        {(values ?? []).map((v) => <option key={v} value={v}>{LABEL[key](v)}</option>)}
      </Select>
    </Field>
  )

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          {select('actor', 'Who', facets.data?.actors, 'w-36')}
          {select('action', 'What', facets.data?.actions, 'w-56')}
          {select('entity_type', 'On', facets.data?.entity_types)}
          <Field label="From"><Input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value, offset: null })} /></Field>
          <Field label="To"><Input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value, offset: null })} /></Field>
        </div>
        <a className="text-sm font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900" href={csvUrl(filters)} download>Export CSV</a>
      </div>
      {list.isPending ? (
        <LoadingState message="Loading the activity history..." />
      ) : list.isError ? (
        <ErrorState title="Could not load the activity history" message={list.error.message} onRetry={() => list.refetch()} />
      ) : (
        <Card>
          <CardBody className="p-0">
            <Table>
              <THead>
                <tr><TH>Demo date</TH><TH>Who</TH><TH>What</TH><TH>On</TH><TH /></tr>
              </THead>
              <TBody>
                {groupRuns(list.data.items).map((item) => {
                  if (item.kind === 'row') return <AuditLine key={item.row.id} r={item.row} open={open} setOpen={setOpen} onRun={onRun} />
                  const first = item.rows[0]
                  const shown = groups.has(item.key)
                  const toggle = () => setGroups((g) => { const n = new Set(g); if (shown) n.delete(item.key); else n.add(item.key); return n })
                  return (
                    <Fragment key={`g${item.key}`}>
                      <TR className="cursor-pointer bg-gray-50/60" onClick={toggle}>
                        <TD className="whitespace-nowrap">{first.sim_time ? formatWhen(first.sim_time) : '-'}</TD>
                        <TD><Badge>{actorLabel(first.actor)}</Badge></TD>
                        <TD className="font-medium">{actionLabel(first.action)} <span className="font-normal text-gray-600">× {item.rows.length}</span></TD>
                        <TD className="text-sm text-gray-600">{first.entity_type ? `${item.rows.length} ${thingLabel(first.entity_type, item.rows.length)}` : '-'}</TD>
                        <TD className="text-right text-xs"><button type="button" aria-expanded={shown} onClick={(e) => { e.stopPropagation(); toggle() }} className="text-brand-700 underline underline-offset-2">{shown ? 'Hide' : `Show all ${item.rows.length}`}</button></TD>
                      </TR>
                      {shown && item.rows.map((r) => <AuditLine key={r.id} r={r} open={open} setOpen={setOpen} onRun={onRun} nested />)}
                    </Fragment>
                  )
                })}
              </TBody>
            </Table>
            {list.data.items.length === 0 && <EmptyState className="py-8" title="Nothing matches these filters" message="Pick All in the filters above to see everything." />}
            <div className="px-4 pb-3">
              <Pagination total={list.data.total} limit={PAGE_SIZE} offset={offset} onChange={(o) => set({ offset: String(o) })} />
            </div>
          </CardBody>
        </Card>
      )}
    </>
  )
}

function AuditLine({ r, open, setOpen, onRun, nested }: {
  r: AuditRow
  open: number | null
  setOpen: (id: number | null) => void
  onRun: (id: number | null) => void
  nested?: boolean
}) {
  const link = entityLink(r)
  const expanded = open === r.id
  return (
    <>
      <TR className="cursor-pointer" onClick={() => setOpen(expanded ? null : r.id)}>
        <TD className={cn('whitespace-nowrap', nested && 'pl-8')}>{r.sim_time ? formatWhen(r.sim_time) : '-'}</TD>
        <TD><Badge>{actorLabel(r.actor)}</Badge></TD>
        <TD className="font-medium">{actionLabel(r.action)}</TD>
        <TD className="text-sm text-gray-600">
          {r.entity_type ? thingLabel(r.entity_type) : '-'}
          {link && (
            r.entity_type === 'planner_run' ? (
              <button type="button" className="ml-2 text-brand-700 underline underline-offset-2 hover:text-brand-900"
                onClick={(e) => { e.stopPropagation(); onRun(r.entity_id) }}>{link.label}</button>
            ) : (
              <Link className="ml-2 text-brand-700 underline underline-offset-2 hover:text-brand-900" to={link.to} onClick={(e) => e.stopPropagation()}>{link.label}</Link>
            )
          )}
        </TD>
        <TD className="text-right text-xs text-brand-700">{expanded ? 'Hide' : 'Details'}</TD>
      </TR>
      {expanded && (
        <tr className="bg-gray-50">
          <td colSpan={5} className="px-4 py-3"><KeyValues lines={flattenDetails(r.details)} /></td>
        </tr>
      )}
    </>
  )
}
