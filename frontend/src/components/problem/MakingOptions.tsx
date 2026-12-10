import { Check, LoaderCircle } from 'lucide-react'
import { MAKING_STAGES, makingStage, type PlannerRun } from '../../lib/planner'
import { cn } from '../ui'

/** While options are being made: the five stages, the current one spinning, with the count while the scheduler works. */
export function MakingOptions({ progress }: { progress: PlannerRun['progress'] | undefined }) {
  const current = makingStage(progress)
  const counting = progress?.stage === 'solving' && progress.total ? ` (${progress.solved ?? 0} of ${progress.total})` : ''
  const second = progress?.round === 2 ? ', second try' : ''
  return (
    <div aria-live="polite" className="space-y-3" data-testid="making-options">
      <p className="text-body font-medium text-gray-900">Making options. This takes about a minute; you can leave this page.</p>
      <ol className="space-y-2">
        {MAKING_STAGES.map((label, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'todo'
          return (
            <li key={label} className="flex items-center gap-3" data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
              <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                state === 'done' && 'bg-brand-600 text-white',
                state === 'current' && 'bg-brand-50 text-brand-700 ring-2 ring-brand-600',
                state === 'todo' && 'bg-white text-gray-400 ring-1 ring-gray-300')}>
                {state === 'done' ? <Check className="h-4 w-4" aria-hidden="true" />
                  : state === 'current' ? <LoaderCircle className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  : <span className="text-xs">{i + 1}</span>}
              </span>
              <span className={cn('text-small', state === 'todo' ? 'text-gray-500' : 'font-medium text-gray-900')}>
                {label}{state === 'current' ? `${i === 2 ? counting : ''}${second}` : ''}
                <span className="sr-only">{state === 'done' ? ' (done)' : state === 'current' ? ' (now)' : ''}</span>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
