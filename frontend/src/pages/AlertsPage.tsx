import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { AlertFacts } from '../components/tracking/AlertFacts'
import { AlertStatusBadge, RiskBadge, ShortfallLabel } from '../components/tracking/Badges'
import { flashClass, useChangedRows } from '../hooks/useChangedRows'
import { Badge, Card, CardBody, Drawer, ErrorState, LoadingState, Pagination, Select, Table, TBody, TD, TH, THead, TR, cn } from '../components/ui'
import { UpdatedAt } from '../components/ui/UpdatedAt'
import { formatDate } from '../lib/format'
import { ageText } from '../lib/inbox'
import { ALERT_STATUS_LABELS, RISK_LABELS } from '../lib/risk'
import { followsText } from '../lib/alertChain'
import { useAlert, useAlerts, type Alert } from '../lib/tracking'

const PAGE_SIZE = 20

export default function AlertsPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const status = params.get('status') ?? 'active'
  const risk = params.get('risk') ?? ''
  const offset = Number(params.get('offset') ?? 0)
  const openId = params.get('id') ? Number(params.get('id')) : null

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  const query = {
    limit: PAGE_SIZE,
    offset,
    active: status === 'active' ? true : undefined,
    status: status === 'active' || status === 'all' ? undefined : status,
    risk_level: risk || undefined,
  }
  const { data, isPending, isError, error, refetch, dataUpdatedAt } = useAlerts(query)
  const flash = useChangedRows(data?.items, (a) => a.id, (a) => `${a.status}|${a.risk_level}|${a.updated_at}`)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alerts"
        description="A course gets an alert when its forecast says it may miss the target. Alerts with plans waiting for a decision come first. Alerts update every simulated week and close themselves after two weeks back on track."
      />
      <div className="flex flex-wrap gap-2">
        <Select className="w-48" aria-label="Status" value={status} onChange={(e) => set({ status: e.target.value, offset: null })}>
          <option value="active">Not resolved</option>
          <option value="all">All alerts</option>
          {Object.entries(ALERT_STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
        <Select className="w-44" aria-label="Risk" value={risk} onChange={(e) => set({ risk: e.target.value, offset: null })}>
          <option value="">Any risk</option>
          {(['high', 'medium', 'low', 'achieved'] as const).map((r) => <option key={r} value={r}>{RISK_LABELS[r]}</option>)}
        </Select>
        <UpdatedAt at={dataUpdatedAt} className="ml-auto self-center" />
      </div>
      {isPending ? (
        <LoadingState message="Loading alerts..." />
      ) : isError ? (
        <ErrorState title="Could not load alerts" message={error.message} onRetry={() => refetch()} />
      ) : (
        <Card>
          <CardBody className="p-0">
            <Table>
              <THead>
                <tr><TH>Course</TH><TH>Risk</TH><TH>Main problem</TH><TH numeric>Forecast</TH><TH>Status</TH><TH>Age</TH><TH>Updated</TH><TH><span className="sr-only">Quick view</span></TH></tr>
              </THead>
              <TBody>
                {data.items.map((a) => (
                  <TR key={a.id} className={cn('cursor-pointer', a.status === 'plans_ready' && 'bg-indigo-50/60', flashClass(flash, a.id))}
                    onClick={() => navigate(`/action-needed/${a.id}`)}>
                    <TD>
                      <div className="font-medium">{a.course_name}</div>
                      {followsText(a) && <div className="text-xs text-gray-500">{followsText(a)}</div>}
                    </TD>
                    <TD><RiskBadge level={a.risk_level} /></TD>
                    <TD><ShortfallLabel type={a.shortfall_type} /></TD>
                    <TD numeric className="whitespace-nowrap">{a.details.projected !== undefined ? `${Math.round(a.details.projected)} of ${a.details.target}` : '-'}</TD>
                    <TD>
                      <div className="flex items-center gap-1">
                        <AlertStatusBadge status={a.status} />
                        {a.stale && <Badge tone="warning">Numbers changed</Badge>}
                        {a.details.closed_as === 'approved_insufficient' && <Badge tone="warning">Plan not enough</Badge>}
                      </div>
                    </TD>
                    <TD className="whitespace-nowrap" title={`Opened ${formatDate(a.opened_at)}`}>{ageText(a.age_days)}</TD>
                    <TD className="whitespace-nowrap">{formatDate(a.updated_at)}</TD>
                    <TD>
                      <button type="button" className="rounded text-sm font-medium text-indigo-700 hover:underline"
                        onClick={(e) => { e.stopPropagation(); set({ id: String(a.id) }) }}>
                        Quick view
                      </button>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            {data.items.length === 0 && <p className="py-6 text-center text-sm text-gray-500">No alerts match. Advance the simulation to let the weekly forecast run.</p>}
            <div className="px-4 pb-3">
              <Pagination total={data.total} limit={PAGE_SIZE} offset={offset} onChange={(o) => set({ offset: String(o) })} />
            </div>
          </CardBody>
        </Card>
      )}
      <AlertDrawer id={openId} onClose={() => set({ id: null })} />
    </div>
  )
}

function AlertDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const { data: a, isPending, isError, error } = useAlert(id)
  return (
    <Drawer open={id !== null} onClose={onClose} title={a ? `${a.course_name} alert` : 'Alert'}>
      {isPending ? (
        <LoadingState message="Loading the alert..." />
      ) : isError ? (
        <ErrorState title="Could not load the alert" message={error.message} />
      ) : (
        <AlertBody a={a} />
      )}
    </Drawer>
  )
}

function AlertBody({ a }: { a: Alert }) {
  return (
    <div className="space-y-6">
      <AlertFacts a={a} />
      <div className="flex flex-wrap gap-4 text-sm">
        <Link to={`/action-needed/${a.id}`} className="font-medium text-indigo-700 hover:underline">
          {a.status === 'plans_ready' ? 'Review the plans' : 'Open planning'}
        </Link>
        <Link to={`/courses/${a.course_id}`} className="text-indigo-700 hover:underline">Open the course</Link>
      </div>
    </div>
  )
}
