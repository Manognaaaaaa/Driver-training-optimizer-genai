import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  Badge, Callout, Card, CardBody, CardHeader, ErrorState, Field, Input, LoadingState, Select, Table, TBody, TD, TH, THead, TR, EmptyState } from '../components/ui'
import { formatDate, formatPercent } from '../lib/format'
import {
  allRows, chartRows, fairnessSummary, formatRatio, GROUP_TYPE_LABELS, useFairness,
  type FairnessScope, type FairnessSummary, type GroupRow, type GroupType,
} from '../lib/fairness'
import { OPTION_STATUS, plain } from '../lib/wording'

export default function FairnessPage() {
  const [scope, setScope] = useState<FairnessScope>('approved')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const q = useFairness(scope, from || undefined, to || undefined)

  return (
    <div className="space-y-6">
      <h2 className="text-xl font-semibold text-gray-900">Is the extra load shared fairly?</h2>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Options">
          <Select className="w-56" value={scope} onChange={(e) => setScope(e.target.value as FairnessScope)}>
            <option value="approved">Options in use</option>
            <option value="proposed">Options offered to trainers</option>
          </Select>
        </Field>
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {q.isPending ? (
        <LoadingState message="Working out who carries the extra load..." />
      ) : q.isError ? (
        <ErrorState title="Could not load the fairness check" message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        <Body data={q.data} />
      )}
    </div>
  )
}

function Body({ data }: { data: FairnessSummary }) {
  const summary = fairnessSummary(allRows(data.groups))
  const tone = data.total_burden === 0 ? 'info' : data.flagged.length > 0 ? 'warning' : 'success'
  return (
    <>
      <Callout tone={tone} title={summary}>
        {data.n_plans} option{data.n_plans === 1 ? '' : 's'} checked, with {data.total_burden} changes asked of drivers in total.
        {' '}A bar past the &ldquo;too high&rdquo; line means a group carries noticeably more than its share.
      </Callout>

      <div className="grid gap-4 lg:grid-cols-3">
        {(['shift', 'depot', 'nationality'] as const).map((kind) => (
          <GroupChart key={kind} kind={kind} rows={data.groups[kind]} flagRatio={data.flag_ratio} />
        ))}
      </div>

      <Callout tone="info" title="Nationality is never sent to the AI.">
        It is only used here, by the app itself, after an option is made, to check that no nationality carries more than its share.
      </Callout>

      <Card>
        <CardHeader title="Options checked" description="Extra load on drivers in each option. A moved booking, a booking outside the driver's preferred slot and a booking on a rest day each count 1." />
        <CardBody className="p-0">
          <Table>
            <THead>
              <tr><TH>Course</TH><TH>Option</TH><TH>Made</TH><TH numeric>Drivers changed</TH><TH numeric>Moves</TH><TH numeric>Outside preferred slot</TH><TH numeric>On a rest day</TH><TH numeric>Highest fair share</TH></tr>
            </THead>
            <TBody>
              {data.plans.map((p) => (
                <TR key={p.plan_id}>
                  <TD>{p.alert_id ? <Link className="text-indigo-700 hover:underline" to={`/action-needed/${p.alert_id}`}>{p.course}</Link> : p.course}</TD>
                  <TD>{p.tag ?? '-'} <span className="text-xs text-gray-500">({OPTION_STATUS[p.status] ?? plain(p.status)})</span></TD>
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
          {data.plans.length === 0 && <EmptyState className="py-8" title="No options in this range yet" message="Pick a wider date range, or switch to all options offered." />}
        </CardBody>
      </Card>

      <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700 space-y-1">
        <p><strong>How this is kept in check.</strong> The scheduler limits how much of an option's changes any one shift or depot may take, for every AI idea.</p>
        <p>Preferred slot: 14:00 for a day-shift day, 18:00 for a night-shift day. Rest day: the driver came off a night shift that morning, so every new booking for a night-shift driver counts as one.</p>
      </div>
    </>
  )
}

function GroupChart({ kind, rows, flagRatio }: { kind: GroupType; rows: GroupRow[]; flagRatio: number }) {
  const chart = chartRows(rows)
  return (
    <Card>
      <CardHeader title={`By ${GROUP_TYPE_LABELS[kind].toLowerCase()}`} />
      <CardBody>
        {chart.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">No changes asked of these groups yet.</p>
        ) : (
          <ResponsiveContainer width="100%" height={Math.max(150, chart.length * 36 + 50)}>
            <BarChart data={chart} layout="vertical" margin={{ left: 8, right: 16, top: 16 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" domain={[0, (max: number) => Math.max(1.5, Math.ceil(max * 4) / 4)]} tickFormatter={(v) => `${v}x`} fontSize={12} />
              <YAxis type="category" dataKey="group" width={90} fontSize={12} />
              <Tooltip formatter={(v) => [formatRatio(Number(v)), 'Share of changes (1.0 = fair)']} />
              <ReferenceLine x={1} stroke="#6b7280" label={{ value: 'fair', position: 'top', fontSize: 11, fill: '#6b7280' }} />
              <ReferenceLine x={flagRatio} stroke="#dc2626" strokeDasharray="4 4"
                label={{ value: 'too high', position: 'top', fontSize: 11, fill: '#dc2626' }} />
              <Bar dataKey="ratio" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                {chart.map((r) => <Cell key={r.group} fill={r.flag ? '#dc2626' : '#0d9488'} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
        <ul className="mt-2 space-y-0.5 text-xs text-gray-600">
          {rows.map((r) => (
            <li key={r.group} className="flex justify-between gap-2">
              <span className="capitalize">{r.group}</span>
              <span className="tabular-nums">
                {r.pool_share === null ? '-' : formatPercent(r.pool_share)} of drivers, {r.burden_share === null ? '-' : formatPercent(r.burden_share)} of changes
                {r.flag && <Badge tone="danger" className="ml-1">Too high</Badge>}
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}
