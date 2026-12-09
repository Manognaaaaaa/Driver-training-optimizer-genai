import { Link } from 'react-router-dom'
import { PageHeader } from '../components/PageHeader'
import { Badge, Card, CardBody, CardHeader, ErrorState, LoadingState, cn } from '../components/ui'
import {
  formatTarget, formatValue, STATUS_LABEL, STATUS_TONE, useRaiMetrics, type Metric, type MetricStatus,
} from '../lib/responsibleAi'

const BAR: Record<MetricStatus, string> = {
  green: 'border-l-green-500', amber: 'border-l-amber-500', red: 'border-l-red-500', no_data: 'border-l-gray-300',
}

export default function ResponsibleAiPage() {
  const q = useRaiMetrics()
  return (
    <div className="space-y-4">
      <PageHeader
        title="Responsible AI"
        description="How well the AI parts of the planner behave: are the strategies valid, are the messages grounded in facts, does any personal data reach a prompt, who carries the burden of changes, and how reliable the AI services are."
      />
      {q.isPending ? (
        <LoadingState message="Measuring..." />
      ) : q.isError ? (
        <ErrorState title="Could not load the metrics" message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
            <span className="font-medium">
              {q.data.status_counts.green} of {q.data.groups.reduce((n, g) => n + g.metrics.length, 0)} metrics on target
            </span>
            {(['amber', 'red', 'no_data'] as const).map((s) => q.data.status_counts[s] > 0 && (
              <Badge key={s} tone={STATUS_TONE[s]}>{q.data.status_counts[s]} {STATUS_LABEL[s].toLowerCase()}</Badge>
            ))}
          </div>
          {q.data.groups.map((g) => (
            <Card key={g.key}>
              <CardHeader title={g.title} />
              <CardBody>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {g.metrics.map((m) => <MetricCard key={m.key} m={m} />)}
                </div>
                {g.key === 'reliability' && Object.keys(q.data.llm.by_provider).length > 0 && (
                  <p className="mt-3 text-sm text-gray-600">
                    Calls by provider: {Object.entries(q.data.llm.by_provider).map(([k, v]) => `${k} ${v}`).join(', ')}.
                    {' '}By task: {Object.entries(q.data.llm.by_task).map(([k, v]) => `${k} ${v}`).join(', ')}.
                  </p>
                )}
                {g.key === 'privacy' && q.data.leakage.stored.length > 0 && (
                  <ul className="mt-3 list-disc pl-5 text-sm text-red-700">
                    {q.data.leakage.stored.map((l) => <li key={l.call_id}>{l.task} call {l.call_id}: {l.issues.join(', ')}</li>)}
                  </ul>
                )}
              </CardBody>
            </Card>
          ))}
          <p className="text-sm text-gray-500">
            How each number is measured is written up in docs/responsible_ai.md. Green means on target, amber close, red off target.
          </p>
        </>
      )}
    </div>
  )
}

function MetricCard({ m }: { m: Metric }) {
  return (
    <div className={cn('rounded-lg border border-gray-200 border-l-4 bg-white p-3', BAR[m.status])}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm text-gray-700">{m.label}</span>
        <Badge tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</Badge>
      </div>
      <div className="mt-1 text-2xl font-semibold text-gray-900">{formatValue(m)}</div>
      <div className="text-xs text-gray-500">
        {formatTarget(m)}{m.n !== null && ` · based on ${m.n}`}
      </div>
      {m.note && <div className="mt-1 text-xs text-gray-600">{m.note}</div>}
      {m.link && <Link className="mt-1 inline-block text-xs text-indigo-600 hover:underline" to={m.link}>Details</Link>}
    </div>
  )
}
