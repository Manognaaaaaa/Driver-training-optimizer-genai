import { useQuery } from '@tanstack/react-query'
import { apiGet } from './api'

export interface UsageRow {
  task: string
  provider: string
  model: string
  calls: number
  input_tokens: number
  output_tokens: number
  total_tokens: number
  cache_hits: number
  failures: number
  avg_latency_ms: number
}

export interface UsageResponse {
  today: UsageRow[]
  all_time: UsageRow[]
}

export interface ProviderStatus {
  name: string
  configured: boolean
  reachable: boolean
  models: string[]
}

export function useLlmUsage() {
  return useQuery({
    queryKey: ['llm', 'usage'],
    queryFn: ({ signal }) => apiGet<UsageResponse>('/api/llm/usage', signal),
    refetchInterval: 10_000,
  })
}

export function useLlmProviders() {
  return useQuery({
    queryKey: ['llm', 'providers'],
    queryFn: ({ signal }) => apiGet<ProviderStatus[]>('/api/llm/providers', signal),
    refetchInterval: 60_000,
  })
}
