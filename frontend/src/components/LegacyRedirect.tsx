import { Navigate, useLocation, useParams } from 'react-router-dom'

/**
 * Sends an old address to its new one, keeping any id, query and #section.
 * `to` may contain ":id", filled from the old path; `query` is added to the old query.
 */
export function LegacyRedirect({ to, query }: { to: string; query?: Record<string, string> }) {
  const { search, hash } = useLocation()
  const params = useParams()
  const path = to.replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(params[k] ?? ''))
  const q = new URLSearchParams(search)
  for (const [k, v] of Object.entries(query ?? {})) q.set(k, v)
  const qs = q.toString()
  return <Navigate replace to={`${path}${qs ? `?${qs}` : ''}${hash}`} />
}
