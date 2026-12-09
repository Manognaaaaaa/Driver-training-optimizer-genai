// Small fetch wrapper for the backend API.
// By default the API is on the same domain under /api: on Vercel (services mode) a rewrite sends /api/* to
// the FastAPI service, and in `npm run dev` Vite's proxy sends it to localhost:8000 (vite.config.ts).
// Set VITE_API_URL only when the API lives elsewhere, for example on Render (see frontend/.env.example).

export const API_URL: string = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  /** The whole error body, for fields beyond detail and code (for example a refused plan's violations). */
  readonly data: Record<string, unknown>

  constructor(status: number, detail: string, code: string, data: Record<string, unknown> = {}) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.data = data
  }
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let resp: Response
  try {
    resp = await fetch(`${API_URL}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError(0, friendlyMessage(0, null), 'network_error')
  }

  const text = await resp.text()
  const data: unknown = text ? safeJson(text) : null

  if (!resp.ok) {
    const err = (data ?? {}) as { detail?: unknown; code?: unknown }
    const detail = friendlyMessage(resp.status, data)
    const code = typeof err.code === 'string' ? err.code : 'http_error'
    throw new ApiError(resp.status, detail, code, (data ?? {}) as Record<string, unknown>)
  }
  return data as T
}

/**
 * The sentence a trainer sees for a failed request. The API's own `detail` is already plain English for the
 * errors it expects; this covers the rest (no connection, server errors, form validation lists, bare codes),
 * so a raw status or error code never reaches the screen.
 */
export function friendlyMessage(status: number, data: unknown): string {
  if (status === 0) return 'Cannot reach the server. Check that the app is running, then try again.'
  const detail = (data as { detail?: unknown } | null)?.detail
  if (status >= 500) return 'Something went wrong on the server. Please try again in a moment.'
  if (Array.isArray(detail)) {
    const first = detail[0] as { loc?: unknown[]; msg?: string } | undefined
    const field = first?.loc?.filter((x) => typeof x === 'string' && x !== 'body' && x !== 'query').at(-1)
    const what = typeof field === 'string' ? field.replace(/_/g, ' ') : 'a value'
    return `Please check ${what}: ${(first?.msg ?? 'it is not valid').replace(/^Value error, /, '')}.`
  }
  if (typeof detail === 'string' && detail.trim() && !/^[a-z0-9_]+$/.test(detail.trim())) return detail
  if (status === 404) return 'That item no longer exists. It may have been changed or removed.'
  if (status === 409) return 'Someone else changed this at the same time. Refresh and try again.'
  return 'That did not work. Please try again.'
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export const apiGet = <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal)
export const apiPost = <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {})
export const apiPut = <T>(path: string, body: unknown) => request<T>('PUT', path, body)
export const apiPatch = <T>(path: string, body: unknown) => request<T>('PATCH', path, body)
export const apiDelete = <T>(path: string) => request<T>('DELETE', path)

export interface HealthResponse {
  status: 'ok'
  database: 'ok'
  tables: number
}
