import { Link, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { AlertStatusBadge, RiskBadge, ShortfallLabel } from '../components/tracking/Badges'
import { Badge, Card, CardBody, Drawer, ErrorState, LoadingState, Pagination, Select, Table, TBody, TD, TH, THead, TR } from '../components/ui'
import { formatDate, formatPercent } from '../lib/format'
import { reasonText } from '../lib/reasons'
import { ALERT_STATUS_LABELS, RISK_LABELS, SHORTFALL_HELP } from '../lib/risk'
import { useAlert, useAlerts, type Alert } from '../lib/tracking'
import { Facts, Section } from './master/shared'

const PAGE_SIZE = 20

export default function AlertsPage() {
  const [params, setParams] = useSearchParams()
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
  const { data, isPending, isError, error, refetch } = useAlerts(query)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Alerts"
        description="A course gets an alert when its forecast says it may miss the target. Alerts update every simulated week and close themselves after two weeks back on track."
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
                <tr><TH>Course</TH><TH>Risk</TH><TH>Main problem</TH><TH>Forecast</TH><TH>Status</TH><TH>Opened</TH><TH>Updated</TH></tr>
              </THead>
              <TBody>
                {data.items.map((a) => (
                  <TR key={a.id} className="cursor-pointer" onClick={() => set({ id: String(a.id) })}>
                    <TD className="font-medium">{a.course_name}</TD>
                    <TD><RiskBadge level={a.risk_level} /></TD>
                    <TD><ShortfallLabel type={a.shortfall_type} /></TD>
                    <TD>{a.details.projected !== undefined ? `${Math.round(a.details.projected)} of ${a.details.target}` : '-'}</TD>
                    <TD>
                      <div className="flex items-center gap-1">
                        <AlertStatusBadge status={a.status} />
                        {a.stale && <Badge tone="warning">Numbers changed</Badge>}
                      </div>
                    </TD>
                    <TD className="whitespace-nowrap">{formatDate(a.opened_at)}</TD>
                    <TD className="whitespace-nowrap">{formatDate(a.updated_at)}</TD>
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
  const d = a.details
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <RiskBadge level={a.risk_level} />
        <AlertStatusBadge status={a.status} />
        {a.stale && <Badge tone="warning">Numbers changed</Badge>}
      </div>
      <Facts
        items={[
          ['Main problem', <ShortfallLabel key="s" type={a.shortfall_type} />],
          ['Completed', `${d.attended ?? '-'} of ${d.target ?? '-'}`],
          ['Forecast for 31 Dec', d.projected !== undefined ? `${Math.round(d.projected)} (${Math.round(d.low ?? 0)} to ${Math.round(d.high ?? 0)})` : '-'],
          ['Chance to hit target', d.p_hit !== undefined ? formatPercent(d.p_hit) : '-'],
          ['Opened', formatDate(a.opened_at)],
          ['Last updated', formatDate(a.updated_at)],
          ...(a.resolved_at ? [['Resolved', formatDate(a.resolved_at)] as [string, string]] : []),
        ]}
      />
      <p className="text-sm text-gray-600">{SHORTFALL_HELP[a.shortfall_type]}</p>
      {a.stale && d.latest && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Since planning started, the forecast moved to {Math.round(d.latest.projected)} completions ({RISK_LABELS[d.latest.risk_level].toLowerCase()}).
        </p>
      )}
      <Section title="Why">
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
          {(d.reasons ?? []).map((r, i) => <li key={i}>{reasonText(r)}</li>)}
        </ul>
      </Section>
      <p className="text-sm text-gray-500">Planning options for this alert arrive in a later phase.</p>
      <Link to={`/courses/${a.course_id}`} className="text-sm text-indigo-600 hover:underline">Open the course</Link>
    </div>
  )
}
