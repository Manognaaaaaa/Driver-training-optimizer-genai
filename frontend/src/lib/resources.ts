// Types, query keys and hooks for the ERP resources.
//
// Query keys are [resource, 'list', params] and [resource, 'detail', id], so a later phase can
// refresh one resource with queryClient.invalidateQueries({ queryKey: [resource] }).

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from './api'

export type Resource = 'drivers' | 'trainers' | 'rooms' | 'courses' | 'sessions' | 'enrollments'
export type Shift = 'day' | 'night' | 'rotating'
export type Params = Record<string, string | number | boolean | null | undefined>

export interface Page<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface Depot {
  id: number
  name: string
}

export interface Driver {
  id: number
  employee_code: string
  name: string
  nationality: string
  shift: Shift
  depot_id: number
  depot_name: string
  hire_date: string
  is_active: boolean
}

export interface Booking {
  enrollment_id: number
  session_id: number
  course_name: string
  start: string
  status: string
}

export interface Absence {
  id: number
  start_date: string
  end_date: string
  reason: string
}

export interface DriverDetail extends Driver {
  note: string | null
  upcoming: Booking[]
  completed: Booking[]
  absences: Absence[]
}

export interface Trainer {
  id: number
  name: string
  max_sessions_per_week: number
  is_active: boolean
  course_ids: number[]
}

export interface TrainerDetail extends Trainer {
  upcoming: { id: number; course_name: string; room_name: string; start: string; status: string }[]
}

export interface Room {
  id: number
  name: string
  depot_id: number
  depot_name: string
  capacity: number
}

export interface Course {
  id: number
  code: string
  name: string
  duration_hours: number
  default_capacity: number
  is_mandatory: boolean
  target: number
}

export interface TrainingSession {
  id: number
  course_id: number
  course_name: string
  trainer_id: number
  trainer_name: string
  room_id: number
  room_name: string
  depot_id: number
  depot_name: string
  start: string
  end: string
  capacity: number
  booked: number
  fill_rate: number
  status: 'scheduled' | 'completed' | 'cancelled'
  source: string
}

export interface RosterRow {
  enrollment_id: number
  driver_id: number
  employee_code: string
  driver_name: string
  shift: Shift
  status: string
}

export interface SessionDetail extends TrainingSession {
  roster: RosterRow[]
}

export interface Enrollment {
  id: number
  driver_id: number
  employee_code: string
  driver_name: string
  session_id: number
  course_name: string
  start: string
  status: string
}

// ---- query keys ---------------------------------------------------------------------------------

export const queryKeys = {
  all: (r: Resource | 'calendar' | 'depots') => [r] as const,
  list: (r: Resource, params: Params) => [r, 'list', params] as const,
  detail: (r: Resource, id: number) => [r, 'detail', id] as const,
  calendar: (params: Params) => ['calendar', params] as const,
  depots: () => ['depots'] as const,
}

// A change to one resource can show up in others (a booking changes a driver's detail, a session's
// fill rate and the calendar), so mutations refresh these too.
const RELATED: Record<Resource, (Resource | 'calendar' | 'sim')[]> = {
  drivers: ['enrollments', 'sessions'],
  trainers: ['sessions', 'calendar'],
  rooms: ['sessions', 'calendar'],
  courses: ['sessions', 'calendar', 'sim'],
  sessions: ['calendar', 'enrollments', 'drivers', 'trainers', 'sim'],
  enrollments: ['sessions', 'calendar', 'drivers', 'sim'],
}

export function toQuery(params: Params): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v))
  }
  const s = qs.toString()
  return s ? `?${s}` : ''
}

// ---- hooks --------------------------------------------------------------------------------------

export function useList<T>(resource: Resource, params: Params, enabled = true) {
  return useQuery({
    queryKey: queryKeys.list(resource, params),
    queryFn: ({ signal }) => apiGet<Page<T>>(`/api/${resource}${toQuery(params)}`, signal),
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useDetail<T>(resource: Resource, id: number | null) {
  return useQuery({
    queryKey: queryKeys.detail(resource, id ?? 0),
    queryFn: ({ signal }) => apiGet<T>(`/api/${resource}/${id}`, signal),
    enabled: id !== null,
  })
}

/** Every item of a small list (courses, rooms, trainers) for dropdowns and lookups. */
export function useAll<T>(resource: Resource) {
  return useList<T>(resource, { limit: 200 })
}

export function useDepots() {
  return useQuery({
    queryKey: queryKeys.depots(),
    queryFn: ({ signal }) => apiGet<Depot[]>('/api/depots', signal),
    staleTime: 5 * 60_000,
  })
}

function useRefresh(resource: Resource) {
  const qc = useQueryClient()
  return () => {
    for (const key of [resource, ...RELATED[resource]]) qc.invalidateQueries({ queryKey: [key] })
  }
}

/** Create (no id) or update (with id). */
export function useSave<TBody, TOut = unknown>(resource: Resource) {
  const refresh = useRefresh(resource)
  return useMutation({
    mutationFn: ({ id, body }: { id?: number; body: TBody }) =>
      id === undefined ? apiPost<TOut>(`/api/${resource}`, body) : apiPatch<TOut>(`/api/${resource}/${id}`, body),
    onSuccess: refresh,
  })
}

export function useRemove(resource: Resource) {
  const refresh = useRefresh(resource)
  return useMutation({
    mutationFn: (id: number) => apiDelete<unknown>(`/api/${resource}/${id}`),
    onSuccess: refresh,
  })
}

/** POST or DELETE on a nested path, such as a driver's absences. */
export function useAction(resource: Resource) {
  const refresh = useRefresh(resource)
  return useMutation({
    mutationFn: ({ method, path, body }: { method: 'POST' | 'DELETE' | 'PATCH'; path: string; body?: unknown }) =>
      method === 'POST' ? apiPost<unknown>(path, body) : method === 'PATCH' ? apiPatch<unknown>(path, body) : apiDelete<unknown>(path),
    onSuccess: refresh,
  })
}
