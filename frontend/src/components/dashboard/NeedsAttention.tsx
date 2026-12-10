import { useQueries } from '@tanstack/react-query'
import { Hand } from 'lucide-react'
import { Link } from 'react-router-dom'
import { apiGet } from '../../lib/api'
import { attentionItems, useAttention } from '../../lib/attention'
import { inboxKeys, type AlertPlans } from '../../lib/inbox'
import { AllClearArt } from '../home/AllClearArt'
import { Card, CardHeader, CourseDot, ErrorState, Skeleton, StatusPill, cn } from '../ui'
import { UpdatedAt } from '../ui/UpdatedAt'
import { usePrefetchProblem } from '../../lib/prefetch'

const BAR = { danger: 'bg-behind', warning: 'bg-amber-500', accent: 'bg-brand-600' }

/** How many options each problem with options ready has, so a row can say "3 options ready". Shares the cache with the problem page. */
function useOptionCounts(alertIds: number[]): Map<number, number> {
  const results = useQueries({
    queries: alertIds.map((id) => ({
      queryKey: inboxKeys.plans(id),
      queryFn: ({ signal }: { signal: AbortSignal }) => apiGet<AlertPlans>(`/api/alerts/${id}/plans`, signal),
    })),
  })
  const counts = new Map<number, number>()
  results.forEach((r, i) => {
    if (r.data) counts.set(alertIds[i], r.data.plans.filter((p) => p.status === 'proposed').length)
  })
  return counts
}

/** The most important part of Home: what a manager should do now, most urgent first, one button each. */
export function NeedsAttention() {
  const prefetch = usePrefetchProblem()
  const a = useAttention()
  const { ready, open, waiting, stuck } = a.lists
  const optionCounts = useOptionCounts(ready.map((x) => x.id))
  if (a.isError) return <ErrorState title="Could not load what needs your attention" message="Check that the server is running." onRetry={a.refetch} />

  // The same list as the sidebar's, with option counts for the "3 options ready" wording.
  const items = a.isPending ? [] : attentionItems(ready, open, waiting, stuck, optionCounts)
  const n = items.length
  return (
    <Card role="region" aria-labelledby="needs-attention">
      <CardHeader
        icon={<Hand />}
        title={<span id="needs-attention">Needs your attention</span>}
        description={a.isPending ? 'Checking...' : n === 0 ? undefined : `${n} thing${n === 1 ? '' : 's'} waiting, most urgent first.`}
        actions={<span className="hidden sm:inline"><UpdatedAt at={a.updatedAt} /></span>}
      />
      {a.isPending ? (
        <div className="space-y-3 p-5" aria-busy="true">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : n === 0 ? (
        <div className="flex flex-col items-center gap-2 px-5 py-8 text-center" data-testid="all-clear">
          <AllClearArt className="h-28 w-36" />
          <p className="text-section text-gray-900">All clear. Nothing needs you right now.</p>
          <p className="max-w-md text-small text-gray-600">A course shows up here when it starts to fall behind, or when a problem report needs your check.</p>
        </div>
      ) : (
        <ul className="divide-y divide-gray-100" data-testid="attention-list">
          {items.map((item, i) => (
            <li key={item.key} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-3.5">
              <span className={cn('hidden h-10 w-1 shrink-0 rounded-full sm:block', BAR[item.tone])} aria-hidden="true" />
              <div className="min-w-0 flex-1 basis-52 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {item.courseId !== undefined && <CourseDot course={item.courseId} />}
                  <StatusPill status={item.status} size="sm" />
                </div>
                <p className="text-body font-medium text-gray-900">{item.title}</p>
                {item.detail && <p className="text-small text-gray-600">{item.detail}</p>}
              </div>
              <Link
                to={item.to}
                onMouseEnter={() => prefetch(item.to)}
                onFocus={() => prefetch(item.to)}
                className={cn(
                  'w-full shrink-0 rounded-lg px-3.5 py-2 text-center text-small font-medium sm:w-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
                  i === 0 ? 'bg-brand-600 text-white hover:bg-brand-700' : 'bg-white text-gray-800 ring-1 ring-inset ring-gray-300 hover:bg-gray-50',
                )}
              >
                {item.action}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
