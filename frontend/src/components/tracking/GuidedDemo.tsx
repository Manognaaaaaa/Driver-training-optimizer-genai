import { Link } from 'react-router-dom'
import { demoSteps } from '../../lib/demo'
import { useAlerts } from '../../lib/tracking'
import { Card, CardBody, CardHeader, cn } from '../ui'

/** Dashboard card: the five-step demo path, each step a link that ticks itself off. */
export function GuidedDemo({ simNow }: { simNow: string }) {
  const alerts = useAlerts({ limit: 50 })
  const steps = demoSteps(simNow, alerts.data?.items ?? [])
  const next = steps.find((s) => !s.done)
  return (
    <Card>
      <CardHeader title="Guided demo" description="The whole loop in five steps: from a course falling behind to the option you chose on the schedule." />
      <CardBody>
        <ol className="grid gap-2 sm:grid-cols-5">
          {steps.map((s) => (
            <li key={s.n}>
              <Link
                to={s.to}
                className={cn(
                  'block h-full rounded-lg border p-3 text-sm hover:border-indigo-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600',
                  s.done ? 'border-green-200 bg-green-50' : s === next ? 'border-indigo-300 bg-indigo-50' : 'border-gray-200',
                )}
                aria-label={`Step ${s.n}: ${s.title}${s.done ? ' (done)' : ''}`}
              >
                <div className="flex items-center gap-2 font-medium text-gray-900">
                  <span
                    className={cn(
                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs',
                      s.done ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-700',
                    )}
                    aria-hidden="true"
                  >
                    {s.done ? '✓' : s.n}
                  </span>
                  {s.title}
                </div>
                <p className="mt-1 text-xs text-gray-600">{s.hint}</p>
              </Link>
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  )
}
