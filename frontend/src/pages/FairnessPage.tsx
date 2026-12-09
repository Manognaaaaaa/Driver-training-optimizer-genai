import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader } from '../components/PageHeader'
import {
  Badge, Card, CardBody, CardHeader, ErrorState, Field, Input, LoadingState, Select, Table, TBody, TD, TH, THead, TR, Tabs,
} from '../components/ui'
import { formatDate, formatPercent } from '../lib/format'
import {
  chartRows, formatRatio, GROUP_TYPE_LABELS, useFairness, type FairnessScope, type FairnessSummary, type GroupType,
} from '../lib/fairness'

export default function FairnessPage() {
  const [scope, setScope] = useState<FairnessScope>('approved')
  const [kind, setKind] = useState<GroupType>('shift')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const q = useFairness(scope, from || undefined, to || undefined)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Fairness"
        description="Who carries the extra load of plan changes. A group's share of the burden is compared with its share of the drivers who still need the course. A ratio above 1.25 means that group carries noticeably more than its share."
      />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Plans">
          <Select className="w-56" value={scope} onChange={(e) => setScope(e.target.value as FairnessScope)}>
            <option value="approved">Approved plans</option>
            <option value="proposed">Plans offered to trainers</option>
          </Select>
        </Field>
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {q.isPending ? (
        <LoadingState message="Working out the burden..." />
      ) : q.isError ? (
        <ErrorState title="Could not load the fairness check" message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        <Body data={q.data} kind={kind} setKind={setKind} />
      )}
    </div>
  )
}

function Body({ data, kind, setKind }: { data: FairnessSummary; kind: GroupType; setKind: (k: GroupType) => void }) {
  const rows = data.groups[kind]
  const chart = chartRows(rows)
  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        <Card><CardBody>
          <div className="text-sm text-gray-500">Plans checked</div>
          <div className="mt-1 text-2xl font-semibold">{data.n_plans}</div>
          <div className="text-sm text-gray-600">{data.total_burden} burden points in total</div>
        </CardBody></Card>
        <Card><CardBody>
          <div className="text-sm text-gray-500">Groups above {data.flag_ratio}</div>
          <div className={`mt-1 text-2xl font-semibold ${data.flagged.length ? 'text-red-700' : 'text-green-700'}`}>{data.flagged.length}</div>
          <div className="text-sm text-gray-600">
            {data.flagged.length ? data.flagged.map((f) => `${f.group} (${GROUP_TYPE_LABELS[f.type].toLowerCase()})`).join(', ') : 'No group carries much more than its share'}
          </div>
        </CardBody></Card>
        <Card><CardBody>
          <div className="text-sm text-gray-500">Highest ratio</div>
          <div className="mt-1 text-2xl font-semibold">{data.worst ? formatRatio(data.worst.ratio) : '-'}</div>
          <div className="text-sm text-gray-600">{data.worst ? `${data.worst.group} (${GROUP_TYPE_LABELS[data.worst.type].toLowerCase()})` : 'No burden yet'}</div>
        </CardBody></Card>
      </div>

      <Card>
        <CardBody>
          <Tabs tabs={(['shift', 'depot', 'nationality'] as const).map((id) => ({ id, label: `By ${GROUP_TYPE_LABELS[id].toLowerCase()}` }))}
            value={kind} onChange={setKind} />
          {chart.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500">
              No burden in these plans yet. Burden comes from moves and from bookings outside a driver's preferred slot or on a rest day.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(180, chart.length * 40 + 40)}>
              <BarChart data={chart} layout="vertical" margin={{ left: 24, right: 24 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" domain={[0, (max: number) => Math.max(1.5, Math.ceil(max * 4) / 4)]} tickFormatter={(v) => `${v}x`} fontSize={12} />
                <YAxis type="category" dataKey="group" width={110} fontSize={12} />
                <Tooltip formatter={(v) => [formatRatio(Number(v)), 'Burden share / pool share']} />
                <ReferenceLine x={data.flag_ratio} stroke="#dc2626" strokeDasharray="4 4"
                  label={{ value: `${data.flag_ratio}`, position: 'top', fontSize: 11, fill: '#dc2626' }} />
                <ReferenceLine x={1} stroke="#9ca3af" />
                <Bar dataKey="ratio" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                  {chart.map((r) => <Cell key={r.group} fill={r.flag ? '#dc2626' : '#6366f1'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
          <Table>
            <THead>
              <tr><TH>{GROUP_TYPE_LABELS[kind]}</TH><TH numeric>Share of drivers needing the course</TH><TH numeric>Share of the burden</TH><TH numeric>Ratio</TH><TH /></tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.group}>
                  <TD className="font-medium capitalize">{r.group}</TD>
                  <TD numeric>{r.pool_share === null ? '-' : formatPercent(r.pool_share)}</TD>
                  <TD numeric>{r.burden_share === null ? '-' : formatPercent(r.burden_share)}</TD>
                  <TD numeric>{formatRatio(r.ratio)}</TD>
                  <TD>{r.flag && <Badge tone="danger">Above {data.flag_ratio}</Badge>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Plans" description="Burden per plan. Moves count 1; a booking outside the driver's preferred slot counts 1; a booking on a rest day counts 1." />
        <CardBody className="p-0">
          <Table>
            <THead>
              <tr><TH>Course</TH><TH>Plan</TH><TH>Made</TH><TH numeric>Drivers changed</TH><TH numeric>Moves</TH><TH numeric>Outside preferred slot</TH><TH numeric>On a rest day</TH><TH numeric>Highest ratio</TH></tr>
            </THead>
            <TBody>
              {data.plans.map((p) => (
                <TR key={p.plan_id}>
                  <TD>{p.alert_id ? <Link className="text-indigo-600 hover:underline" to={`/alerts/${p.alert_id}`}>{p.course}</Link> : p.course}</TD>
                  <TD>{p.tag ?? '-'} <span className="text-xs text-gray-500">({p.status})</span></TD>
                  <TD className="whitespace-nowrap">{p.sim_time ? formatDate(p.sim_time) : '-'}</TD>
                  <TD numeric>{p.drivers}</TD>
                  <TD numeric>{p.moves}</TD>
                  <TD numeric>{p.off_slot}</TD>
                  <TD numeric>{p.rest_day}</TD>
                  <TD numeric>{formatRatio(p.worst_ratio)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.plans.length === 0 && <p className="py-6 text-center text-sm text-gray-500">No plans in this range yet.</p>}
        </CardBody>
      </Card>

      <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700 space-y-1">
        <p><strong>How this is kept in check.</strong> The solver caps how much of a plan's changes any one shift or depot may take, as part of every strategy.</p>
        <p>Nationality is never given to the AI. It is only used here, in code, after a plan is made, to check that no nationality carries more than its share.</p>
        <p>Preferred slot: 14:00 for a day-shift day, 18:00 for a night-shift day. Rest day: the driver came off a night shift that morning, so every new booking for a night-shift driver counts as one.</p>
      </div>
    </>
  )
}
