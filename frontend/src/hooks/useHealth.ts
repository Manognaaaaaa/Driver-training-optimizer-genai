import { useQuery } from '@tanstack/react-query'
import { apiGet, type HealthResponse } from '../lib/api'

// Polls /api/health so the top bar can show whether the backend is reachable.
export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: ({ signal }) => apiGet<HealthResponse>('/api/health', signal),
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
    retry: false,
    staleTime: 0,
  })
}
