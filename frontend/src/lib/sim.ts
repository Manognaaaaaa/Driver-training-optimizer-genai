import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPost } from './api'

export interface SimState {
  now: string
  seed: number
  year: number
  day_of_year: number
}

export interface AdvanceResult {
  state: SimState
  sessions_completed: number
  attended: number
  no_shows: number
  disruptions: number
  absences: number
  bookings: number
}

export interface CourseProgress {
  course_code: string
  course_name: string
  target: number
  attended: number
  booked_upcoming: number
  completion: number
  expected: number
}

export function useSimState() {
  return useQuery({
    queryKey: ['sim', 'state'],
    queryFn: ({ signal }) => apiGet<SimState>('/api/sim/state', signal),
    retry: false,
  })
}

export function useSimProgress() {
  return useQuery({
    queryKey: ['sim', 'progress'],
    queryFn: ({ signal }) => apiGet<CourseProgress[]>('/api/sim/progress', signal),
    retry: false,
  })
}

// Moving the clock changes almost everything, so every query is refreshed afterwards.
export function useAdvance() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (days: number) => apiPost<AdvanceResult>('/api/sim/advance', { days }),
    onSuccess: () => qc.invalidateQueries(),
  })
}

export function useReset() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (seed?: number) => apiPost<SimState>('/api/sim/reset', seed === undefined ? {} : { seed }),
    onSuccess: () => qc.invalidateQueries(),
  })
}
