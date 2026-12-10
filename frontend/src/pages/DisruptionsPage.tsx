import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { DisruptionCard } from '../components/disruptions/DisruptionCard'
import { ManualForm } from '../components/disruptions/ManualForm'
import { PageHeader } from '../components/PageHeader'
import {
  Badge, Button, Card, CardBody, CardHeader, ErrorState, LoadingState, Pagination, Select, Table, TBody, TD, TH, THead,
  TR, Tabs, cn,
} from '../components/ui'
import {
  STATUS_INFO, disruptionSummary, fetchDisruption, sourceLabel, useDisruptions, useParse, type Disruption, type DisruptionStatus,
} from '../lib/disruptions'
import { formatWhen } from '../lib/format'
import { flashClass, useChangedRows } from '../hooks/useChangedRows'
import { UpdatedAt } from '../components/ui/UpdatedAt'
import { W } from '../lib/wording'

type Tab = 'describe' | 'manual'
const PAGE_SIZE = 15
const EXAMPLES = ['Ahmed is off sick from next Sunday to Wednesday', 'Quoz A room is closed this Thursday',
  'Cancel the First Aid session next Monday at 09:00']

export default function DisruptionsPage() {
  const [tab, setTab] = useState<Tab>('describe')
  const [current, setCurrent] = useState<Disruption | null>(null)
  // ?open=<id> (from the Dashboard's "Needs your attention") opens that disruption's check card.
  const [params, setParams] = useSearchParams()
  const openId = Number(params.get('open'))
  useEffect(() => {
    if (!openId) return
    let live = true
    fetchDisruption(openId).then((d) => { if (live) setCurrent(d) }).catch(() => {})
    setParams((p) => { p.delete('open'); return p }, { replace: true })
    return () => { live = false }
  }, [openId, setParams])

  return (
    <div className="space-y-6">
      <PageHeader
        title={W.reportAProblem}
        description="Trainer sick or room closed? Type what happened in your own words. The app shows what would change, and nothing changes until you confirm."
      />
      <Card>
        <CardBody>
          <Tabs<Tab>
            tabs={[{ id: 'describe', label: 'Describe what happened' }, { id: 'manual', label: 'Manual form' }]}
            value={tab}
            onChange={setTab}
          />
          {tab === 'describe' ? <DescribeBox onParsed={setCurrent} quiet={current !== null} /> : <ManualForm onCreated={setCurrent} />}
        </CardBody>
      </Card>
      {current && (
        <DisruptionCard key={current.id} d={current} onChange={setCurrent} onUseManual={() => setTab('manual')} />
      )}
      <History onOpen={setCurrent} />
    </div>
  )
}

/** quiet: a check card is open below, so its Confirm button is this screen's main action. */
function DescribeBox({ onParsed, quiet }: { onParsed: (d: Disruption) => void; quiet: boolean }) {
  const [text, setText] = useState('')
  const parse = useParse()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim()) parse.mutate(text.trim(), { onSuccess: onParsed })
  }
  return (
    <form className="space-y-3" onSubmit={submit}>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-gray-700">Message</span>
        <textarea
          className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          rows={3}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="For example: Ahmed is off sick from next Sunday to Wednesday"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant={quiet ? 'secondary' : 'primary'} disabled={!text.trim()} loading={parse.isPending}>{parse.isPending ? 'Reading...' : 'Read message'}</Button>
        <span className="text-xs text-gray-500">Try:</span>
        {EXAMPLES.map((x) => (
          <button key={x} type="button" className="text-xs text-indigo-700 hover:underline" onClick={() => setText(x)}>{x}</button>
        ))}
      </div>
      {parse.isError && <ErrorState title="Could not read the message" message={parse.error.message} />}
    </form>
  )
}

function History({ onOpen }: { onOpen: (d: Disruption) => void }) {
  const [status, setStatus] = useState('')
  const [source, setSource] = useState('')
  const [offset, setOffset] = useState(0)
  const { data, isPending, isError, error, refetch, dataUpdatedAt } = useDisruptions({
    status: status || undefined, source: source || undefined, limit: PAGE_SIZE, offset,
  })
  const flash = useChangedRows(data?.items, (d) => d.id, (d) => d.status)
  return (
    <Card>
      <CardHeader
        title="History"
        description="Every problem report: typed by you, entered by hand, or made by the demo clock. Click a row that needs a check to open it."
        actions={
          <div className="flex items-center gap-2">
            <UpdatedAt at={dataUpdatedAt} />
            <Select className="w-44" aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0) }}>
              <option value="">Any status</option>
              {(Object.keys(STATUS_INFO) as DisruptionStatus[]).map((s) => <option key={s} value={s}>{STATUS_INFO[s].label}</option>)}
            </Select>
            <Select className="w-36" aria-label="Source" value={source} onChange={(e) => { setSource(e.target.value); setOffset(0) }}>
              <option value="">Any source</option>
              <option value="typed">Typed or manual</option>
              <option value="simulator">Demo clock</option>
            </Select>
          </div>
        }
      />
      <CardBody className="p-0">
        {isPending ? (
          <LoadingState message="Loading problem reports..." />
        ) : isError ? (
          <ErrorState title="Could not load problem reports" message={error.message} onRetry={() => refetch()} />
        ) : (
          <>
            <Table>
              <THead>
                <tr><TH>Reported</TH><TH>Source</TH><TH>What happened</TH><TH>Status</TH></tr>
              </THead>
              <TBody>
                {data.items.map((d) => {
                  const info = STATUS_INFO[d.status]
                  const open = d.status === 'parsed' || d.status === 'needs_confirmation' || d.source === 'typed'
                  return (
                    <TR key={d.id} className={cn(open && 'cursor-pointer', flashClass(flash, d.id))} onClick={open ? () => onOpen(d) : undefined}>
                      <TD className="whitespace-nowrap">{d.sim_time ? formatWhen(d.sim_time) : '-'}</TD>
                      <TD>{sourceLabel(d)}</TD>
                      <TD className="max-w-xl">
                        {d.raw_text && <p className="text-xs text-gray-500">"{d.raw_text}"</p>}
                        <p>{disruptionSummary(d)}</p>
                      </TD>
                      <TD><Badge tone={info.tone}>{info.label}</Badge></TD>
                    </TR>
                  )
                })}
              </TBody>
            </Table>
            {data.items.length === 0 && <p className="py-6 text-center text-sm text-gray-500">No problem reports yet.</p>}
            <div className="px-4 pb-3">
              <Pagination total={data.total} limit={PAGE_SIZE} offset={offset} onChange={setOffset} />
            </div>
          </>
        )}
      </CardBody>
    </Card>
  )
}
