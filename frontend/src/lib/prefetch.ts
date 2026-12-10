// Start loading a problem before it is opened, so the Problem page shows at once. Same query keys and requests as
// the page itself (useAlert, useAlertPlans), so the page reuses what is already in the cache.
import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { apiGet } from './api'
import { inboxKeys, type AlertPlans } from './inbox'
import { trackingKeys, type Alert } from './tracking'

const FRESH_MS = 30_000

/** The problem id in a link like "/action-needed/12", or null for any other link. */
export function problemIdFrom(to: string): number | null {
  const m = to.match(/^\/action-needed\/(\d+)(?:[?#].*)?$/)
  return m ? Number(m[1]) : null
}

/** Returns a handler for onMouseEnter / onFocus that loads the problem and its options in the background. */
export function usePrefetchProblem() {
  const qc = useQueryClient()
  return useCallback((to: string) => {
    const id = problemIdFrom(to)
    if (id === null) return
    void qc.prefetchQuery({ queryKey: trackingKeys.alert(id), queryFn: ({ signal }) => apiGet<Alert>(`/api/alerts/${id}`, signal), staleTime: FRESH_MS })
    void qc.prefetchQuery({ queryKey: inboxKeys.plans(id), queryFn: ({ signal }) => apiGet<AlertPlans>(`/api/alerts/${id}/plans`, signal), staleTime: FRESH_MS })
  }, [qc])
}
