import { useState } from 'react'
import { PageHeader } from '../components/PageHeader'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  ErrorState,
  LoadingState,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  cn,
} from '../components/ui'
import { formatMs, formatNumber } from '../lib/format'
import { useLlmProviders, useLlmUsage, type ProviderStatus, type UsageRow } from '../lib/llm'

const PROVIDER_LABELS: Record<string, string> = {
  groq: 'Groq',
  gemini: 'Gemini',
  ollama: 'Ollama (local)',
  cache: 'Cache',
}

type Period = 'today' | 'all_time'

export default function LlmUsagePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="LLM usage"
        description="Every AI call the app makes: which service answered, how many tokens it used, how long it took, and how often the cache saved a call."
      />
      <ProvidersSection />
      <UsageSection />
    </div>
  )
}

function ProvidersSection() {
  const { data, isPending, isError, error, refetch } = useLlmProviders()
  if (isPending) return <LoadingState message="Checking AI services..." />
  if (isError) return <ErrorState title="Could not load AI services" message={error.message} onRetry={() => refetch()} />

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {data.map((p) => (
        <ProviderCard key={p.name} provider={p} />
      ))}
    </div>
  )
}

function ProviderCard({ provider }: { provider: ProviderStatus }) {
  const status = !provider.configured
    ? { tone: 'neutral' as const, label: 'Not set up' }
    : provider.reachable
      ? { tone: 'success' as const, label: 'Reachable' }
      : { tone: 'danger' as const, label: 'Not reachable' }
  return (
    <Card>
      <CardBody className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-gray-900">{PROVIDER_LABELS[provider.name] ?? provider.name}</span>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
        <ul className="space-y-0.5 text-xs text-gray-500">
          {provider.models.map((m) => (
            <li key={m} className="truncate font-mono" title={m}>
              {m}
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  )
}

function UsageSection() {
  const [period, setPeriod] = useState<Period>('today')
  const { data, isPending, isError, error, refetch } = useLlmUsage()

  const rows = data ? data[period] : []
  const totals = sumRows(rows)

  return (
    <Card>
      <CardHeader
        title="Calls by task"
        description="Failures include invalid replies that were repaired or passed to the next service."
        actions={
          <div className="flex rounded-lg border border-gray-200 p-0.5" role="group" aria-label="Period">
            {(['today', 'all_time'] as const).map((p) => (
              <Button
                key={p}
                size="sm"
                variant="ghost"
                aria-pressed={period === p}
                className={cn('h-7', period === p && 'bg-gray-100 text-gray-900')}
                onClick={() => setPeriod(p)}
              >
                {p === 'today' ? 'Today' : 'All time'}
              </Button>
            ))}
          </div>
        }
      />
      <CardBody>
        {isPending ? (
          <LoadingState message="Loading usage..." />
        ) : isError ? (
          <ErrorState title="Could not load usage" message={error.message} onRetry={() => refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={period === 'today' ? 'No AI calls today' : 'No AI calls yet'}
            message="Calls appear here as soon as any feature, or the smoke test, uses an AI service."
          />
        ) : (
          <>
            <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat label="Calls" value={formatNumber(totals.calls)} />
              <Stat label="Tokens" value={formatNumber(totals.tokens)} />
              <Stat label="Cache hits" value={formatNumber(totals.cacheHits)} />
              <Stat label="Failed attempts" value={formatNumber(totals.failures)} />
            </div>
            <Table>
              <THead>
                <tr>
                  <TH>Task</TH>
                  <TH>Service</TH>
                  <TH>Model</TH>
                  <TH className="text-right">Calls</TH>
                  <TH className="text-right">Tokens in</TH>
                  <TH className="text-right">Tokens out</TH>
                  <TH className="text-right">Cache hits</TH>
                  <TH className="text-right">Failures</TH>
                  <TH className="text-right">Avg time</TH>
                </tr>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={`${r.task}|${r.provider}|${r.model}`}>
                    <TD className="font-medium">{r.task}</TD>
                    <TD>{PROVIDER_LABELS[r.provider] ?? r.provider}</TD>
                    <TD className="font-mono text-xs">{r.model}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{formatNumber(r.calls)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{formatNumber(r.input_tokens)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{formatNumber(r.output_tokens)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{formatNumber(r.cache_hits)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">
                      {r.failures > 0 ? <Badge tone="warning">{formatNumber(r.failures)}</Badge> : '0'}
                    </TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{formatMs(r.avg_latency_ms)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </>
        )}
      </CardBody>
    </Card>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-gray-200 px-3 py-2">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-lg font-semibold text-gray-900 tabular-nums">{value}</div>
    </div>
  )
}

function sumRows(rows: UsageRow[]) {
  return rows.reduce(
    (acc, r) => ({
      calls: acc.calls + r.calls,
      tokens: acc.tokens + r.total_tokens,
      cacheHits: acc.cacheHits + r.cache_hits,
      failures: acc.failures + r.failures,
    }),
    { calls: 0, tokens: 0, cacheHits: 0, failures: 0 },
  )
}
