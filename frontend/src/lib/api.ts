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
  } catch {
    throw new ApiError(0, 'Cannot reach the server.', 'network_error')
  }

  const text = await resp.text()
  const data: unknown = text ? safeJson(text) : null

  if (!resp.ok) {
    const err = (data ?? {}) as { detail?: unknown; code?: unknown }
    const detail = typeof err.detail === 'string' ? err.detail : `Request failed (${resp.status}).`
    const code = typeof err.code === 'string' ? err.code : 'http_error'
    throw new ApiError(resp.status, detail, code, (data ?? {}) as Record<string, unknown>)
  }
  return data as T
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
