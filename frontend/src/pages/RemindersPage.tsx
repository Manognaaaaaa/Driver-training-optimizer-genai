import { useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import {
  Badge, Card, CardBody, CardHeader, ErrorState, LoadingState, Pagination, Select, Table, TBody, TD, TH, THead, TR,
} from '../components/ui'
import { formatDate, formatDateTime, formatNumber, formatPercent } from '../lib/format'
import {
  formatInterval, formatPoints, formatRate, GROUP_LABELS, intervalVerdict, OUTCOME_LABELS, OUTCOME_TONES,
  useReminders, useReminderSummary, type GroupStats, type ReminderGroup, type ReminderSummary,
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
        description="Each demo Saturday, drivers likely to miss next week's session are split at random: half get a short reminder, half get none, for comparison. Check here whether reminders help."
      />
      {summary.isPending ? (
        <LoadingState message="Loading the reminder results..." />
      ) : summary.isError ? (
        <ErrorState title="Could not load the reminder results" message={summary.error.message} onRetry={() => summary.refetch()} />
      ) : (
        <SummaryBlock s={summary.data} />
      )}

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
        <Card>
          <CardBody className="p-0">
            <Table>
              <THead>
                <tr><TH>Picked</TH><TH>Driver</TH><TH>Session</TH><TH>Group</TH><TH className="w-[40%]">Message</TH><TH>Outcome</TH></tr>
              </THead>
              <TBody>
                {list.data.items.map((r) => (
                  <TR key={r.id}>
                    <TD className="whitespace-nowrap">{r.week ? formatDate(r.week) : '-'}</TD>
                    <TD>
                      <div className="font-medium">{r.driver.name}</div>
                      <div className="text-xs text-gray-500">{r.driver.employee_code} · {r.driver.shift} shift</div>
                    </TD>
                    <TD>
                      <div>{r.course}</div>
                      <div className="whitespace-nowrap text-xs text-gray-500">{formatDateTime(r.session_start)}</div>
                      {r.predicted_show_up !== null && (
                        <div className="text-xs text-gray-500">Expected show-up {formatRate(r.predicted_show_up)}</div>
                      )}
                    </TD>
                    <TD><Badge>{r.group === 'treatment' ? 'Got a reminder' : 'No reminder'}</Badge></TD>
                    <TD>
                      {r.text ? (
                        <div className="space-y-1">
                          <p className="text-sm text-gray-800">{r.text}</p>
                          <Badge>{r.source === 'llm' ? 'Written by AI' : 'Standard template'}</Badge>
                        </div>
                      ) : (
                        <span className="text-sm text-gray-500">No reminder (for comparison)</span>
                      )}
                    </TD>
                    <TD><Badge tone={OUTCOME_TONES[r.outcome]}>{OUTCOME_LABELS[r.outcome]}</Badge></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            {list.data.items.length === 0 && (
              <p className="py-6 text-center text-sm text-gray-500">No reminders yet. They are picked every demo Saturday, from the second week on.</p>
            )}
            <div className="px-4 pb-3">
              <Pagination total={list.data.total} limit={PAGE_SIZE} offset={offset} onChange={(o) => set({ offset: String(o) })} />
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  )
}

function GroupCard({ g, stats }: { g: ReminderGroup; stats: GroupStats }) {
  return (
    <Card>
      <CardBody>
        <div className="text-sm text-gray-500">{GROUP_LABELS[g]}</div>
        <div className="mt-1 text-2xl font-semibold">{formatRate(stats.show_up_rate)}</div>
        <div className="text-sm text-gray-600">showed up, from {formatNumber(stats.finished)} finished sessions</div>
        <div className="mt-2 text-xs text-gray-500">
          {formatNumber(stats.count)} bookings · {stats.attended} attended · {stats.no_show} did not show · {stats.upcoming} not happened yet
          {stats.cancelled > 0 && ` · ${stats.cancelled} cancelled`}
        </div>
      </CardBody>
    </Card>
  )
}

function SummaryBlock({ s }: { s: ReminderSummary }) {
  const d = s.difference
  const totalTokens = s.weeks.reduce((n, w) => n + w.tokens, 0)
  const calls = s.weeks.reduce((n, w) => n + w.llm_calls, 0)
  const failed = s.weeks.reduce((n, w) => n + w.failed_calls, 0)
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <GroupCard g="treatment" stats={s.groups.treatment} />
        <GroupCard g="control" stats={s.groups.control} />
        <Card>
          <CardBody>
            <div className="text-sm text-gray-500">Measured difference</div>
            <div className="mt-1 text-2xl font-semibold">{d ? formatPoints(d.difference) : '-'}</div>
            {d && <div className="text-sm text-gray-600">{formatInterval(d).replace(/^\S+ points /, '')}</div>}
            <div className="mt-2 text-xs text-gray-500">Configured effect: {formatPoints(s.configured_effect)}</div>
            <p className="mt-2 text-xs text-gray-600">{intervalVerdict(d, s.configured_effect)}</p>
          </CardBody>
        </Card>
      </div>
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        The reminder effect in this demo is an assumption: the demo clock adds {formatPoints(s.configured_effect)} to a
        reminded driver's chance of showing up. The difference above measures that assumption back. It is not evidence
        of how much real reminders help.
      </div>
      <Card>
        <CardHeader
          title="Weekly batches"
          description={`Bookings with an expected show-up below ${formatPercent(s.threshold)} are picked. ${s.messages.llm} messages written by AI, ${s.messages.template} from the standard template. ${calls} AI calls (${formatNumber(totalTokens)} units of AI text).${failed ? ` ${failed} AI calls could not be made (for example the AI service was not set up), so the template was used.` : ''}`}
        />
        <CardBody className="p-0">
          <Table>
            <THead>
              <tr><TH>Saturday</TH><TH numeric>Picked</TH><TH numeric>Reminder</TH><TH numeric>No reminder</TH><TH numeric>Written by AI</TH><TH numeric>Template</TH><TH numeric>AI calls</TH><TH numeric>AI text per call</TH></tr>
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
          {s.weeks.length === 0 && <p className="py-4 text-center text-sm text-gray-500">No weekly batches yet.</p>}
        </CardBody>
      </Card>
    </div>
  )
}
