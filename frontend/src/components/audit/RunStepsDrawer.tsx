import {
  BookOpenText, CalendarCog, CircleCheck, Hand, Lightbulb, MessageSquareText, SearchCheck, Trophy, TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { RUN_STEP, stepLabel, stepSummary, type StepIcon } from '../../lib/activityTimeline'
import { flattenDetails, useRunTimeline, type TimelineStep } from '../../lib/audit'
import { formatDateTime, formatMs } from '../../lib/format'
import { Drawer, ErrorState, HelpTip, LoadingState, cn } from '../ui'
import { KeyValues } from './KeyValues'

const ICON: Record<StepIcon, LucideIcon> = {
  problem: TriangleAlert, read: BookOpenText, ideas: Lightbulb, build: CalendarCog, check: SearchCheck,
  pick: Trophy, message: MessageSquareText, done: CircleCheck, choice: Hand,
}

const TONE: Record<TimelineStep['state'], string> = {
  done: 'bg-ok-soft text-ok ring-emerald-200',
  warn: 'bg-watch-soft text-watch ring-amber-200',
  skip: 'bg-gray-50 text-gray-400 ring-gray-200',
  pending: 'bg-info-soft text-info ring-blue-200',
}

const STATE_TEXT: Record<TimelineStep['state'], string> = {
  done: 'Done', warn: 'Needs a look', skip: 'Skipped', pending: 'Waiting',
}

/** One search for options, step by step: from the problem to your choice. */
export function RunStepsDrawer({ runId, onClose }: { runId: number | null; onClose: () => void }) {
  const q = useRunTimeline(runId)
  return (
    <Drawer
      open={runId !== null}
      onClose={onClose}
      title={<span className="inline-flex items-center gap-2">How the AI made these <HelpTip label="About these steps">Every step the app and the AI took, in order. The AI suggests ideas, the scheduler turns each idea into exact bookings and the rule check tests every one before you see it.</HelpTip></span>}
      subtitle={q.data ? `${q.data.course ?? 'A course'}${q.data.duration_ms !== null ? `, took ${formatMs(q.data.duration_ms)}` : ''}` : undefined}
    >
      {q.isPending ? (
        <LoadingState message="Loading the steps..." />
      ) : q.isError ? (
        <ErrorState title="Could not load the steps" message={q.error.message} onRetry={() => q.refetch()} />
      ) : (
        <div className="space-y-4">
          <Link className="text-small font-medium text-brand-700 underline underline-offset-2 hover:text-brand-900" to={`/action-needed/${q.data.alert_id}`}>Open the problem</Link>
          <ol className="space-y-0" data-testid="run-steps">
            {q.data.steps.map((s, i) => {
              const Icon = ICON[RUN_STEP[s.key]?.icon ?? 'done']
              const last = i === q.data.steps.length - 1
              return (
                <li key={`${s.key}-${i}`} className="relative flex gap-3 pb-5">
                  {!last && <span className="absolute left-4 top-9 -bottom-0 w-px bg-gray-200" aria-hidden="true" />}
                  <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-1 ring-inset', TONE[s.state])} aria-hidden="true">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-small font-medium text-gray-900">{stepLabel(s.key, s.title)}</span>
                      <span className="text-xs text-gray-500">{s.at ? formatDateTime(s.at) : STATE_TEXT[s.state]}</span>
                    </div>
                    <p className="text-small text-gray-700">{stepSummary(s.summary)}</p>
                    {Object.keys(s.details).length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-brand-700">More detail</summary>
                        <KeyValues lines={flattenDetails(s.details)} />
                      </details>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </Drawer>
  )
}
