import { Fragment, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { KeyValues } from '../components/audit/KeyValues'
import { RunTimelineDrawer } from '../components/howAiMade/RunTimeline'
import { PageHeader } from '../components/PageHeader'
import {
  Badge, Card, CardBody, ErrorState, Field, Input, LoadingState, Pagination, Select, Table, TBody, TD, TH, THead, TR, cn,
} from '../components/ui'
import { csvUrl, entityLink, flattenDetails, groupRuns, useAudit, useAuditFacets, type AuditFilters, type AuditRow } from '../lib/audit'
import { W, actionLabel, actorLabel, thingLabel } from '../lib/wording'

const LABEL = { actor: actorLabel, action: actionLabel, entity_type: (v: string) => thingLabel(v) }
import { formatWhen } from '../lib/format'

const PAGE_SIZE = 50

export default function AuditLogPage() {
  const [params, setParams] = useSearchParams()
  const filters: AuditFilters = {
    actor: params.get('actor') ?? '', action: params.get('action') ?? '', entity_type: params.get('entity_type') ?? '',
    from: params.get('from') ?? '', to: params.get('to') ?? '',
  }
  const offset = Number(params.get('offset') ?? 0)
  const runId = params.get('run') ? Number(params.get('run')) : null
  const [open, setOpen] = useState<number | null>(null)
  const [groups, setGroups] = useState<Set<number>>(new Set())
  const onRun = (id: number | null) => set({ run: String(id) })
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }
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
    <div className="space-y-6">
      <PageHeader
        title={W.activity}
        description="Everything the app, the AI, the demo clock and people changed, newest first. Click a row to see the details."
        actions={<a className="text-sm font-medium text-indigo-700 hover:underline" href={csvUrl(filters)} download>Export CSV</a>}
      />
      <div className="flex flex-wrap items-end gap-3">
        {select('actor', 'Who', facets.data?.actors, 'w-36')}
        {select('action', 'What', facets.data?.actions, 'w-56')}
        {select('entity_type', 'On', facets.data?.entity_types)}
        <Field label="From"><Input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value, offset: null })} /></Field>
        <Field label="To"><Input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value, offset: null })} /></Field>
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
                <tr><TH>When (demo date)</TH><TH>Who</TH><TH>What</TH><TH>On</TH><TH /></tr>
              </THead>
              <TBody>
                {groupRuns(list.data.items).map((item) => {
                  if (item.kind === 'row') return <AuditLine key={item.row.id} r={item.row} open={open} setOpen={setOpen} onRun={onRun} />
                  const first = item.rows[0]
                  const shown = groups.has(item.key)
                  const toggle = () => setGroups((g) => { const n = new Set(g); if (shown) n.delete(item.key); else n.add(item.key); return n })
                  return (
                    <Fragment key={`g${item.key}`}>
                      <TR className="cursor-pointer bg-gray-50/60" onClick={toggle} aria-expanded={shown}>
                        <TD className="whitespace-nowrap">{first.sim_time ? formatWhen(first.sim_time) : '-'}</TD>
                        <TD><Badge>{actorLabel(first.actor)}</Badge></TD>
                        <TD className="font-medium">{actionLabel(first.action)} <span className="font-normal text-gray-600">× {item.rows.length}</span></TD>
                        <TD className="text-sm text-gray-600">{first.entity_type ? `${item.rows.length} ${thingLabel(first.entity_type, item.rows.length)}` : '-'}</TD>
                        <TD className="text-right text-xs text-indigo-700">{shown ? 'Hide' : `Show all ${item.rows.length}`}</TD>
                      </TR>
                      {shown && item.rows.map((r) => <AuditLine key={r.id} r={r} open={open} setOpen={setOpen} onRun={onRun} nested />)}
                    </Fragment>
                  )
                })}
              </TBody>
            </Table>
            {list.data.items.length === 0 && <p className="py-6 text-center text-sm text-gray-500">Nothing matches these filters.</p>}
            <div className="px-4 pb-3">
              <Pagination total={list.data.total} limit={PAGE_SIZE} offset={offset} onChange={(o) => set({ offset: String(o) })} />
            </div>
          </CardBody>
        </Card>
      )}
      <RunTimelineDrawer runId={runId} onClose={() => set({ run: null })} />
    </div>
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
              <button type="button" className="ml-2 text-indigo-700 hover:underline"
                onClick={(e) => { e.stopPropagation(); onRun(r.entity_id) }}>{link.label}</button>
            ) : (
              <Link className="ml-2 text-indigo-700 hover:underline" to={link.to} onClick={(e) => e.stopPropagation()}>{link.label}</Link>
            )
          )}
        </TD>
        <TD className="text-right text-xs text-indigo-700">{expanded ? 'Hide' : 'Details'}</TD>
      </TR>
      {expanded && (
        <tr className="bg-gray-50">
          <td colSpan={5} className="px-4 py-3"><KeyValues lines={flattenDetails(r.details)} /></td>
        </tr>
      )}
    </>
  )
}
