// Live updates (Phase 11). The backend sends one Server-Sent Event per change, after it is committed.
// Each event names the TanStack Query keys to refresh; a few also show a toast.
import { useSyncExternalStore } from 'react'

export type LiveType =
  | 'hello'
  | 'sim_advanced'
  | 'alert_changed'
  | 'planner_progress'
  | 'plan_approved'
  | 'disruption_applied'
  | 'reminders_created'
  | 'calendar_synced'

export interface LiveEvent {
  id: number
  type: LiveType
  data: Record<string, unknown>
  at: string
}

/** null means "refresh everything". */
export type Keys = readonly (readonly unknown[])[] | null

export const calendarSyncKeys = { outbox: () => ['calendar-sync', 'outbox'] as const }

/** Which queries an event makes out of date. */
export function keysFor(ev: LiveEvent): Keys {
  switch (ev.type) {
    case 'sim_advanced':
    case 'plan_approved':
      return null
    case 'alert_changed':
      return [['alerts'], ['tracking'], ['planner', 'runs']]
    case 'planner_progress': {
      const run = ['planner', 'run', Number(ev.data.run_id)]
      const finished = ev.data.status === 'done' || ev.data.status === 'failed'
      return finished ? [run, ['planner', 'runs'], ['alerts'], ['tracking'], ['llm']] : [run]
    }
    case 'disruption_applied':
      return [['disruptions'], ['sessions'], ['calendar'], ['enrollments'], ['alerts'], ['tracking'], ['sim']]
    case 'reminders_created':
      return [['reminders']]
    case 'calendar_synced':
      return [calendarSyncKeys.outbox(), ['audit']]
    default:
      return []
  }
}

/** The toast for an event, or null. Only the moments a trainer should notice. */
export function toastFor(ev: LiveEvent): string | null {
  const course = typeof ev.data.course === 'string' ? ev.data.course : 'A course'
  if (ev.type === 'plan_approved') return `${course}: a plan was approved and the schedule updated.`
  if (ev.type === 'alert_changed' && ev.data.notify) {
    if (ev.data.change === 'opened') return `${course}: new alert, the forecast says it may miss its target.`
    if (ev.data.change === 'resolved') return `${course}: alert resolved, back on track.`
    if (ev.data.change === 'plans_ready') return `${course}: plans are ready for a decision.`
  }
  return null
}

export function parseEvent(raw: string): LiveEvent | null {
  try {
    const ev = JSON.parse(raw) as LiveEvent
    return typeof ev?.type === 'string' ? ev : null
  } catch {
    return null
  }
}

// ---- connection state, shared by the top bar and the planner's fallback polling ----

export type LiveStatus = 'connecting' | 'live' | 'offline'
let status: LiveStatus = 'connecting'
const listeners = new Set<() => void>()

export function setLiveStatus(next: LiveStatus) {
  if (next === status) return
  status = next
  for (const l of listeners) l()
}

export function getLiveStatus(): LiveStatus {
  return status
}

export function useLiveStatus(): LiveStatus {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    getLiveStatus,
  )
}
