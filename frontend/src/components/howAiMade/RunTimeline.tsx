import { Link } from 'react-router-dom'
import { formatDateTime, formatMs, formatNumber } from '../../lib/format'
import { flattenDetails, useRunTimeline, type TimelineStep } from '../../lib/audit'
import { Badge, Drawer, ErrorState, HelpTip, LoadingState, cn } from '../ui'
import { KeyValues } from '../audit/KeyValues'

const DOT: Record<TimelineStep['state'], string> = {
  done: 'bg-green-500',
  warn: 'bg-amber-500',
  skip: 'bg-gray-300',
  pending: 'bg-indigo-400',
}

/** A planner run step by step, from the alert to the trainer's decision. */
export function RunTimelineDrawer({ runId, onClose }: { runId: number | null; onClose: () => void }) {
  const q = useRunTimeline(runId)
  return (
    <Drawer open={runId !== null} onClose={onClose} title={<span className="inline-flex items-center gap-2">How the AI made these <HelpTip label="About this timeline">Every step the app and the AI took, in order. The scheduler turns each AI idea into exact bookings and the rule check tests every one. Tokens are the pieces of text the AI reads and writes.</HelpTip></span>}
      subtitle={q.data ? `${q.data.course ?? 'Course'}, search for options ${q.data.run_id}` : undefined}>
      {q.isPending ? (
        <LoadingState message="Loading the run..." />
      ) : q.isError ? (
        <ErrorState title="Could not load the run" message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        <div className="space-y-4" data-help-section>
          <div className="flex flex-wrap gap-2 text-sm text-gray-600">
            <Badge>{q.data.llm_calls} AI calls</Badge>
            <Badge>{formatNumber(q.data.total_tokens)} tokens</Badge>
            {q.data.duration_ms !== null && <Badge>{formatMs(q.data.duration_ms)}</Badge>}
            <Link className="text-indigo-700 hover:underline" to={`/action-needed/${q.data.alert_id}`}>Open the problem</Link>
          </div>
          <ol className="relative space-y-4 border-l border-gray-200 pl-5">
            {q.data.steps.map((s, i) => (
              <li key={`${s.key}-${i}`} className="relative">
                <span className={cn('absolute -left-[26px] top-1.5 h-3 w-3 rounded-full ring-4 ring-white', DOT[s.state])} />
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-gray-900">{s.title}</span>
                  {s.at && <span className="text-xs text-gray-500">{formatDateTime(s.at)}</span>}
                </div>
                <p className="text-sm text-gray-700">{s.summary}</p>
                {Object.keys(s.details).length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-xs text-indigo-700">Details</summary>
                    <KeyValues lines={flattenDetails(s.details)} />
                  </details>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Drawer>
  )
}
