import { alertSteps } from '../../lib/alertSteps'
import type { Alert } from '../../lib/tracking'
import { cn } from '../ui'

/** Detected → Planning → Plans ready → Approved, with a hint for the current step. */
export function AlertStepper({ alert }: { alert: Alert }) {
  const { steps, hint } = alertSteps(alert)
  return (
    <nav aria-label="Progress on this problem" className="rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-sm">
      <ol className="flex items-center gap-2">
        {steps.map((s, i) => (
          <li key={s.label} className="flex flex-1 items-center gap-2" aria-current={s.state === 'current' ? 'step' : undefined}>
            <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
              s.state === 'done' && 'bg-indigo-600 text-white',
              s.state === 'current' && 'border-2 border-indigo-600 bg-white text-indigo-700',
              s.state === 'todo' && 'border border-gray-300 bg-white text-gray-600')}>
              {s.state === 'done' ? <span aria-hidden="true">✓</span> : i + 1}
            </span>
            <span className={cn('text-sm', s.state === 'todo' ? 'text-gray-600' : 'font-medium text-gray-900')}>
              {s.label}<span className="sr-only">{s.state === 'done' ? ' (done)' : s.state === 'current' ? ' (current step)' : ''}</span>
            </span>
            {i < steps.length - 1 && (
              <span className={cn('h-0.5 flex-1 rounded', steps[i + 1].state === 'todo' ? 'bg-gray-200' : 'bg-indigo-600')} aria-hidden="true" />
            )}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm text-gray-700">{hint}</p>
    </nav>
  )
}
