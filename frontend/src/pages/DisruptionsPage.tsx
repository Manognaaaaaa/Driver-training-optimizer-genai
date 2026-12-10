import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { DisruptionCard } from '../components/disruptions/DisruptionCard'
import { ManualForm } from '../components/disruptions/ManualForm'
import { PageHeader } from '../components/PageHeader'
import {
  Badge, Button, Card, CardBody, CardHeader, ErrorState, LoadingState, Pagination, Select, Tabs, cn, EmptyState } from '../components/ui'
import {
  EXAMPLES, STATUS_INFO, disruptionSummary, fetchDisruption, sourceLabel, useDisruptions, useParse, type Disruption, type DisruptionStatus,
} from '../lib/disruptions'
import { formatDate } from '../lib/format'
import { flashClass, useChangedRows } from '../hooks/useChangedRows'
import { UpdatedAt } from '../components/ui/UpdatedAt'
import { W } from '../lib/wording'
import { plainError } from '../lib/plainErrors'

type Tab = 'describe' | 'manual'
const PAGE_SIZE = 15
export default function DisruptionsPage() {
  const [tab, setTab] = useState<Tab>('describe')
  const [current, setCurrent] = useState<Disruption | null>(null)
  // ?open=<id> (from Home's "Needs your attention") opens that report.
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
        description="Trainer sick or room closed? Say what happened in your own words. The app shows what would change, and nothing changes until you confirm."
      />
      <Card>
        <CardBody>
          <Tabs<Tab>
            tabs={[{ id: 'describe', label: 'Describe it' }, { id: 'manual', label: 'Fill in a form instead' }]}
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

/** quiet: a report is open below, so its Confirm button is this screen's main action. */
function DescribeBox({ onParsed, quiet }: { onParsed: (d: Disruption) => void; quiet: boolean }) {
  const [text, setText] = useState('')
  const parse = useParse()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (text.trim()) parse.mutate(text.trim(), { onSuccess: onParsed })
  }
  return (
    <form className="space-y-3" onSubmit={submit}>
      <label className="block space-y-2">
        <span className="text-title text-gray-900">What happened?</span>
        <textarea
          className={cn('block w-full rounded-xl border border-gray-300 px-4 py-3 text-body shadow-xs focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20',
            parse.isPending && 'animate-pulse motion-reduce:animate-none')}
          rows={3}
          maxLength={2000}
          value={text}
          readOnly={parse.isPending}
          onChange={(e) => setText(e.target.value)}
          placeholder="For example: Trainer Ahmed is off sick next Tuesday"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2" aria-label="Examples">
        <span className="text-xs text-gray-600">Try one:</span>
        {EXAMPLES.map((x) => (
          <button key={x} type="button" onClick={() => setText(x)}
            className="rounded-full bg-white px-3 py-1 text-xs text-gray-800 ring-1 ring-inset ring-gray-300 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-600">
            {x}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant={quiet ? 'secondary' : 'primary'} disabled={!text.trim()} loading={parse.isPending}>
          {parse.isPending ? 'Reading your message...' : 'Read my message'}
        </Button>
        {parse.isPending && <span className="text-small text-gray-600" aria-live="polite">Reading your message... this takes a few seconds.</span>}
      </div>
      {parse.isError && <ErrorState title="Could not read the message" message={plainError(parse.error)} />}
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
        description="Every problem report: typed by you, filled in with the form, or made by the demo clock. Click one to open it."
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
            <ol className="divide-y divide-gray-100" data-testid="history">
              {data.items.map((d) => {
                const info = STATUS_INFO[d.status]
                const open = d.status === 'parsed' || d.status === 'needs_confirmation' || d.source === 'typed'
                const body = (
                  <>
                    <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-gray-300 ring-4 ring-white" aria-hidden="true" />
                    <span className="min-w-0 flex-1 space-y-0.5">
                      <span className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                        {d.sim_time ? formatDate(d.sim_time) : 'Earlier'}
                        <span className="rounded-full bg-gray-100 px-2 py-0.5">{sourceLabel(d)}</span>
                      </span>
                      {d.raw_text && <span className="block text-small text-gray-800">"{d.raw_text}"</span>}
                      <span className="block text-small text-gray-600">{disruptionSummary(d)}</span>
                    </span>
                    <Badge tone={info.tone}>{info.label}</Badge>
                  </>
                )
                return (
                  <li key={d.id} className={flashClass(flash, d.id)}>
                    {open ? (
                      <button type="button" onClick={() => onOpen(d)} className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-brand-600">{body}</button>
                    ) : (
                      <div className="flex items-start gap-3 px-5 py-3">{body}</div>
                    )}
                  </li>
                )
              })}
            </ol>
            {data.items.length === 0 && <EmptyState className="py-8" title="No problem reports yet" message="When you describe a problem above, or the demo clock reports one, it shows here." />}
            <div className="px-4 pb-3">
              <Pagination total={data.total} limit={PAGE_SIZE} offset={offset} onChange={setOffset} />
            </div>
          </>
        )}
      </CardBody>
    </Card>
  )
}
