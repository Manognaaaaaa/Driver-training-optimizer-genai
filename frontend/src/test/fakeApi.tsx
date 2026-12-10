// Test helpers: a fake server (no network) and the providers every page needs.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { vi } from 'vitest'

/** Answers fetch() from a table of URL fragments; anything else is a 404. Nothing leaves the test. */
export function fakeFetch(routes: Record<string, unknown>) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    const hit = Object.keys(routes).sort((a, b) => b.length - a.length).find((k) => url.includes(k))
    if (hit === undefined) return new Response(JSON.stringify({ detail: 'not found', code: 'not_found' }), { status: 404 })
    return new Response(JSON.stringify(routes[hit]), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

const page = <T,>(items: T[]) => ({ items, total: items.length, limit: 20, offset: 0 })

/** A small demo: 2 problems waiting (1 with options), 1 problem report waiting for a check. */
export const DEMO_API = {
  '/api/health': { status: 'ok' },
  '/api/sim/state': { now: '2026-03-26T09:00:00', seeded: true },
  '/api/alerts?status=plans_ready': page([{ id: 7, course_name: 'First Aid', risk_level: 'high', status: 'plans_ready', details: {} }]),
  '/api/alerts?status=open': page([{ id: 8, course_name: 'EV Handling', risk_level: 'medium', status: 'open', details: {} }]),
  '/api/disruptions?status=parsed': page([{ id: 3, raw_text: 'Trainer Ahmed is sick', status: 'parsed' }]),
  '/api/disruptions?status=needs_confirmation': page([]),
}

export function Providers({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } })
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
