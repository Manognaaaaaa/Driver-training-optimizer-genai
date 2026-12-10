import { Check } from 'lucide-react'
import { cn } from './cn'

export type StepState = 'done' | 'current' | 'upcoming'

/** Steps before `current` are done, `current` is the one happening now, the rest are still to come. */
export function stepState(index: number, current: number): StepState {
  return index < current ? 'done' : index === current ? 'current' : 'upcoming'
}

/**
 * Horizontal steps, for "where is this in its life". `current` is the index of the step happening now;
 * pass steps.length to show every step done.
 */
export function StepBar({ steps, current, className }: {
  steps: { label: string; hint?: string }[]
  current: number
  className?: string
}) {
  return (
    <ol className={cn('flex items-start', className)}>
      {steps.map((s, i) => {
        const state = stepState(i, current)
        return (
          <li key={s.label} className="flex flex-1 items-start last:flex-none" data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
            <div className="flex flex-col items-center gap-1.5 text-center">
              <span
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold',
                  state === 'done' && 'bg-brand-700 text-white',
                  state === 'current' && 'bg-white text-brand-800 ring-2 ring-brand-600',
                  state === 'upcoming' && 'bg-white text-gray-500 ring-1 ring-gray-300',
                )}
              >
                {state === 'done' ? <Check className="h-4 w-4" aria-hidden="true" /> : i + 1}
              </span>
              <span className={cn('max-w-28 text-small', state === 'upcoming' ? 'text-gray-500' : 'font-medium text-gray-900')}>
                {s.label}
                <span className="sr-only">{state === 'done' ? ' (done)' : state === 'current' ? ' (now)' : ' (to come)'}</span>
              </span>
              {s.hint && state === 'current' && <span className="max-w-36 text-xs text-gray-600">{s.hint}</span>}
            </div>
            {i < steps.length - 1 && (
              <span className={cn('mx-2 mt-4 h-0.5 flex-1 rounded-full', i < current ? 'bg-brand-600' : 'bg-gray-200')} aria-hidden="true" />
            )}
          </li>
        )
      })}
    </ol>
  )
}
