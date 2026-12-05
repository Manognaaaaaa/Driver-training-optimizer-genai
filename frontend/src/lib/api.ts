// Small fetch wrapper for the backend API.
// Base URL comes from VITE_API_URL (see frontend/.env.example).

export const API_URL: string = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, detail: string, code: string) {
    super(detail)
    this.name = 'ApiError'
    this.status = status
    this.code = code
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
    throw new ApiError(resp.status, detail, code)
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
