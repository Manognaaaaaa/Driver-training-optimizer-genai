import { Check, X } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { demoBannerHidden, demoSteps, setDemoBannerHidden, subscribeDemoBanner } from '../../lib/demo'
import { useAlerts } from '../../lib/tracking'
import { cn } from '../ui'

/** A slim, dismissible strip with the five demo steps as numbered chips. Done steps get a tick; the next one is highlighted. */
export function DemoBanner({ simNow }: { simNow: string }) {
  const hidden = useSyncExternalStore(subscribeDemoBanner, demoBannerHidden, () => false)
  const alerts = useAlerts({ limit: 50 })
  if (hidden) return null
  const steps = demoSteps(simNow, alerts.data?.items ?? [])
  // Until the problems have loaded, steps 2 to 4 cannot be ticked, so do not point at a "next" step yet.
  const next = alerts.isPending ? undefined : steps.find((s) => !s.done)
  return (
    <aside aria-label="Demo steps" className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2">
      <span className="order-1 text-small font-medium text-brand-800">Demo in 5 steps:</span>
      <ol className="order-3 flex w-full flex-wrap items-center gap-1.5 sm:order-2 sm:w-auto sm:flex-1">
        {steps.map((s) => (
          <li key={s.n}>
            <Link
              to={s.to}
              title={s.hint}
              className={cn(
                'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
                s.done ? 'bg-ok-soft text-emerald-800 ring-emerald-200'
                  : s === next ? 'bg-brand-600 text-white ring-brand-600 hover:bg-brand-700'
                  : 'bg-white text-gray-700 ring-gray-200 hover:bg-gray-50',
              )}
            >
              <span aria-hidden="true" className={cn('flex h-4 w-4 items-center justify-center rounded-full text-[10px]',
                s.done ? 'bg-ok text-white' : s === next ? 'bg-white text-brand-700' : 'bg-gray-200 text-gray-700')}>
                {s.done ? <Check className="h-3 w-3" /> : s.n}
              </span>
              <span className="sr-only">Step {s.n}: </span>{s.title}{s.done ? <span className="sr-only"> (done)</span> : s === next ? <span className="sr-only"> (next)</span> : null}
            </Link>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => setDemoBannerHidden(true)}
        aria-label="Hide the demo steps"
        title="Hide. Bring it back from Help."
        className="order-2 ml-auto rounded-md p-1 text-brand-800 sm:order-3 hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </aside>
  )
}
