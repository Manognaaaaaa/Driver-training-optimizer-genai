import { useQuery } from '@tanstack/react-query'
import { apiGet } from './api'

export type GroupType = 'shift' | 'depot' | 'nationality'
export type FairnessScope = 'approved' | 'proposed'

export interface GroupRow {
  group: string
  burden: number
  pool: number
  burden_share: number | null
  pool_share: number | null
  ratio: number | null
  flag: boolean
}

export interface PlanBurden {
  plan_id: number
  alert_id: number | null
  course: string | null
  status: string
  tag: string | null
  rank: number | null
  sim_time: string | null
  drivers: number
  burden: number
  moves: number
  off_slot: number
  rest_day: number
  pool: number
  worst_ratio: number | null
}

export interface FairnessSummary {
  scope: FairnessScope
  flag_ratio: number
  plans: PlanBurden[]
  n_plans: number
  total_burden: number
  groups: Record<GroupType, GroupRow[]>
  flagged: (GroupRow & { type: GroupType })[]
  worst: { ratio: number; type: GroupType; group: string } | null
}

export const GROUP_TYPE_LABELS: Record<GroupType, string> = { shift: 'Shift', depot: 'Depot', nationality: 'Nationality' }

/** "1.18x" or a dash when the group has no burden to compare. */
export function formatRatio(r: number | null): string {
  return r === null ? '-' : `${r.toFixed(2)}x`
}

/** Chart rows: groups with a ratio, largest first, with a capitalised label. */
export function chartRows(rows: GroupRow[]): { group: string; ratio: number; flag: boolean }[] {
  return rows
    .filter((r) => r.ratio !== null)
    .map((r) => ({ group: r.group.charAt(0).toUpperCase() + r.group.slice(1), ratio: r.ratio as number, flag: r.flag }))
    .sort((a, b) => b.ratio - a.ratio)
}

export function useFairness(scope: FairnessScope, from?: string, to?: string) {
  const q = new URLSearchParams({ scope })
  if (from) q.set('from', from)
  if (to) q.set('to', to)
  return useQuery({
    queryKey: ['fairness', scope, from ?? '', to ?? ''],
    queryFn: ({ signal }) => apiGet<FairnessSummary>(`/api/fairness/summary?${q}`, signal),
  })
}

/** How a group is named in a sentence: "Rotating-shift drivers", "Drivers at Jebel Ali", "Indian drivers". */
export function groupPhrase(type: GroupType, group: string, start = true): string {
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  const g = type === 'nationality' ? cap(group) : group
  if (type === 'shift') return `${start ? cap(group) : group}-shift drivers`
  if (type === 'depot') return `${start ? 'Drivers' : 'drivers'} at ${g}`
  return `${g} drivers`
}

/**
 * One plain sentence on the whole fairness check. `rows` are the groups of every kind, each with its type.
 * "Rotating-shift drivers carry more changes than their share." / "Changes are shared fairly across every group."
 */
export function fairnessSummary(rows: (GroupRow & { type: GroupType })[]): string {
  if (!rows.some((r) => r.ratio !== null)) return 'No changes have been asked of drivers yet, so there is nothing to compare.'
  const flagged = rows.filter((r) => r.flag).sort((a, b) => (b.ratio ?? 0) - (a.ratio ?? 0))
  if (flagged.length === 0) return 'Changes are shared fairly across every group.'
  const names = flagged.slice(0, 2).map((r, i) => groupPhrase(r.type, r.group, i === 0))
  const more = flagged.length - names.length
  const who = more > 0 ? `${names.join(', ')} and ${more} more group${more === 1 ? '' : 's'}` : names.join(' and ')
  return `${who} carry more changes than their share.`
}

/** Every group row with its type, for fairnessSummary. */
export function allRows(groups: Record<GroupType, GroupRow[]>): (GroupRow & { type: GroupType })[] {
  return (Object.keys(groups) as GroupType[]).flatMap((type) => groups[type].map((r) => ({ ...r, type })))
}
