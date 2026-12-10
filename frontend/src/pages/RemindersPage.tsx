import { useSearchParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader } from '../components/PageHeader'
import {
  Badge, Callout, Card, CardBody, CardHeader, ErrorState, HelpTip, LoadingState, Pagination, Select, StatusPill, Table, TBody, TD, TH, THead, TR, EmptyState } from '../components/ui'
import { formatDate, formatDateTime, formatNumber, formatPercent } from '../lib/format'
import {
  firstName, formatInterval, formatPoints, formatRate, GROUP_LABELS, intervalVerdict, OUTCOME_LABELS, OUTCOME_STATUS,
  reminderResult, useReminders, useReminderSummary, type ReminderRow, type ReminderSummary,
} from '../lib/reminders'

const PAGE_SIZE = 20

export default function RemindersPage() {
  const [params, setParams] = useSearchParams()
  const group = params.get('group') ?? ''
  const outcome = params.get('outcome') ?? ''
  const offset = Number(params.get('offset') ?? 0)
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  const summary = useReminderSummary()
  const list = useReminders({ limit: PAGE_SIZE, offset, group: group || undefined, outcome: outcome || undefined })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reminders"
        description="The app sends reminders to drivers who might miss a session. Half of them get no reminder, so we can see if reminders help."
      />
      {summary.isPending ? (
        <LoadingState message="Loading the reminder results..." />
      ) : summary.isError ? (
        <ErrorState title="Could not load the reminder results" message={summary.error.message} onRetry={() => summary.refetch()} />
      ) : (
        <ResultBlock s={summary.data} />
      )}

      <Card>
        <CardHeader title="Recent reminders" />
        <CardBody className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Select className="w-52" aria-label="Group" value={group} onChange={(e) => set({ group: e.target.value, offset: null })}>
              <option value="">Both groups</option>
              {(['treatment', 'control'] as const).map((g) => <option key={g} value={g}>{GROUP_LABELS[g]}</option>)}
            </Select>
            <Select className="w-48" aria-label="Outcome" value={outcome} onChange={(e) => set({ outcome: e.target.value, offset: null })}>
              <option value="">Any outcome</option>
              {(Object.keys(OUTCOME_LABELS) as (keyof typeof OUTCOME_LABELS)[]).map((o) => <option key={o} value={o}>{OUTCOME_LABELS[o]}</option>)}
            </Select>
          </div>
          {list.isPending ? (
            <LoadingState message="Loading reminders..." />
          ) : list.isError ? (
            <ErrorState title="Could not load reminders" message={list.error.message} onRetry={() => list.refetch()} />
          ) : (
            <>
              {list.data.items.length === 0 ? (
                <EmptyState className="py-8" title="No reminders yet" message="They are picked every demo Saturday, from the second week on. Move the demo date forward on Demo controls." />
              ) : (
                <ul className="space-y-3">
                  {list.data.items.map((r) => <Bubble key={r.id} r={r} />)}
                </ul>
              )}
              <Pagination total={list.data.total} limit={PAGE_SIZE} offset={offset} onChange={(o) => set({ offset: String(o) })} />
            </>
          )}
        </CardBody>
      </Card>
    </div>
  )
}

/** One reminder as a message bubble: who, which session, the message (or none) and what happened. */
function Bubble({ r }: { r: ReminderRow }) {
  return (
    <li className="flex flex-wrap items-start gap-3" data-testid="reminder">
      <div className="min-w-0 flex-1 basis-72">
        <div className="mb-1 text-xs text-gray-500">
          <span className="font-medium text-gray-800">{firstName(r.driver.name)}</span> · {r.course} · {formatDateTime(r.session_start)}
        </div>
        {r.text ? (
          <div className="inline-block max-w-prose rounded-2xl rounded-tl-sm bg-brand-50 px-4 py-2.5 text-sm text-gray-900 ring-1 ring-brand-100">
            {r.text}
            <div className="mt-1 text-xs text-gray-500">{r.source === 'llm' ? 'Written by AI' : 'Standard wording'}</div>
          </div>
        ) : (
          <div className="inline-block rounded-2xl rounded-tl-sm border border-dashed border-gray-300 px-4 py-2.5 text-sm italic text-gray-500">
            No reminder: comparison group
          </div>
        )}
      </div>
      <StatusPill size="sm" status={OUTCOME_STATUS[r.outcome]} label={OUTCOME_LABELS[r.outcome]} className="mt-6" />
    </li>
  )
}

function ResultBlock({ s }: { s: ReminderSummary }) {
  const d = s.difference
  const t = s.groups.treatment
  const c = s.groups.control
  const clear = d !== null && (d.low > 0 || d.high < 0)
  const chart = [
    { name: 'With a reminder', rate: t.show_up_rate, finished: t.finished, fill: '#0d9488' },
    { name: 'Without', rate: c.show_up_rate, finished: c.finished, fill: '#9ca3af' },
  ]
  const hasRates = chart.every((b) => b.rate !== null)
  return (
    <div className="space-y-4">
      <Callout tone={clear ? 'success' : 'info'} title={reminderResult(s)} />

      <Card>
        <CardHeader title="How often drivers turned up" />
        <CardBody>
          {hasRates ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={chart.map((b) => ({ ...b, pct: (b.rate ?? 0) * 100 }))} margin={{ top: 24, right: 16, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" fontSize={12} />
                <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} fontSize={12} />
                <Tooltip formatter={(v) => [formatPercent(Number(v) / 100), 'Turned up']} />
                <Bar dataKey="pct" radius={[6, 6, 0, 0]} maxBarSize={80} isAnimationActive={false}>
                  {chart.map((b) => <Cell key={b.name} fill={b.fill} />)}
                  <LabelList dataKey="pct" position="top" formatter={(v: unknown) => `${Math.round(Number(v))}%`} fontSize={12} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="py-6 text-center text-sm text-gray-500">The chart appears once sessions in both groups have finished.</p>
          )}
          <p className="mt-2 flex items-start gap-2 text-sm text-gray-600">
            <HelpTip label="How sure is this?">
              The difference is measured on a limited number of sessions, so it is not exact. The range shows where the
              true difference most likely lies. If the range includes zero, we cannot yet tell whether reminders help.
            </HelpTip>
            <span>
              From {formatNumber(t.finished)} finished sessions with a reminder and {formatNumber(c.finished)} without.
              {d && <> Difference: {formatInterval(d)}. </>}
              {intervalVerdict(d, s.configured_effect)}
            </span>
          </p>
        </CardBody>
      </Card>

      <p className="text-xs text-gray-600">
        In this demo the effect of a reminder is set by the demo clock: it adds {formatPoints(s.configured_effect)} to a
        reminded driver&apos;s chance of turning up. The result above measures that setting back; it is not evidence of how
        much real reminders help.
      </p>

      <HowSent s={s} />
    </div>
  )
}

/** The weekly batches and AI use, folded away. */
function HowSent({ s }: { s: ReminderSummary }) {
  const totalText = s.weeks.reduce((n, w) => n + w.tokens, 0)
  const calls = s.weeks.reduce((n, w) => n + w.llm_calls, 0)
  const failed = s.weeks.reduce((n, w) => n + w.failed_calls, 0)
  return (
    <details className="rounded-xl border border-gray-200 bg-white px-4 py-3">
      <summary className="cursor-pointer select-none text-sm font-medium text-gray-800">How the reminders were sent</summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-gray-600">
          Every demo Saturday, bookings with an expected turn-up below {formatPercent(s.threshold)} are picked and split at
          random. {s.messages.llm} messages were written by AI and {s.messages.template} used the standard wording.
          {' '}{calls} AI requests ({formatNumber(totalText)} units of AI text).
          {failed > 0 && ` ${failed} AI requests could not be made, so the standard wording was used.`}
        </p>
        <div className="flex flex-wrap gap-2 text-xs text-gray-600">
          <Badge>{GROUP_LABELS.treatment}: {formatNumber(s.groups.treatment.count)} ({formatRate(s.groups.treatment.show_up_rate)} came)</Badge>
          <Badge>{GROUP_LABELS.control}: {formatNumber(s.groups.control.count)} ({formatRate(s.groups.control.show_up_rate)} came)</Badge>
        </div>
        <Table>
          <THead>
            <tr><TH>Saturday</TH><TH numeric>Picked</TH><TH numeric>Reminder</TH><TH numeric>No reminder</TH><TH numeric>Written by AI</TH><TH numeric>Standard wording</TH><TH numeric>AI requests</TH><TH numeric>AI text per request</TH></tr>
          </THead>
          <TBody>
            {s.weeks.map((w, i) => (
              <TR key={`${w.week}-${i}`}>
                <TD className="whitespace-nowrap">{w.week ? formatDate(w.week) : '-'}</TD>
                <TD numeric>{w.candidates}</TD>
                <TD numeric>{w.treatment}</TD>
                <TD numeric>{w.control}</TD>
                <TD numeric>{w.llm}</TD>
                <TD numeric>{w.template}</TD>
                <TD numeric>{w.llm_calls}</TD>
                <TD numeric>{w.llm_calls ? w.tokens_per_batch.map(formatNumber).join(', ') : '-'}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
        {s.weeks.length === 0 && <p className="py-2 text-center text-sm text-gray-500">No weekly batches yet.</p>}
      </div>
    </details>
  )
}
