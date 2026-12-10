import type { Alert } from './tracking'

export interface DemoStep {
  n: number
  title: string
  hint: string
  to: string
  done: boolean
}

export const DEMO_WEEKS = 20

/** True once the simulated clock is at least `weeks` weeks past 1 January. */
export function pastWeeks(simNow: string, weeks: number): boolean {
  const now = new Date(simNow)
  const start = new Date(now.getFullYear(), 0, 1)
  return (now.getTime() - start.getTime()) / 86_400_000 >= weeks * 7
}

const PLANNED = new Set(['plans_ready', 'approved', 'no_valid_plans', 'rejected'])

/** The five guided demo steps, each ticked off from what has already happened. */
export function demoSteps(simNow: string, alerts: Alert[]): DemoStep[] {
  const ready = alerts.find((a) => a.status === 'plans_ready')
  const open = alerts.find((a) => a.status === 'open')
  const planned = alerts.some((a) => PLANNED.has(a.status))
  const approved = alerts.some((a) => a.status === 'approved')
  const target = ready ?? open ?? alerts[0]
  return [
    { n: 1, title: `Advance ${DEMO_WEEKS} weeks`, hint: 'On Demo controls, move the demo date on so courses fall behind.',
      to: '/demo', done: pastWeeks(simNow, DEMO_WEEKS) },
    { n: 2, title: 'Open a problem', hint: 'The app lists every course likely to miss its target under Action needed.',
      to: target ? `/action-needed/${target.id}` : '/action-needed', done: alerts.length > 0 },
    { n: 3, title: 'Find options', hint: 'On the problem, the AI suggests ideas, the scheduler turns them into bookings and the best 3 are shown.',
      to: target ? `/action-needed/${target.id}` : '/action-needed', done: planned },
    { n: 4, title: 'Use an option', hint: 'Every option gets a rule check again before it changes the schedule.',
      to: ready ? `/action-needed/${ready.id}` : '/action-needed', done: approved },
    { n: 5, title: 'See the schedule', hint: 'The new sessions appear on the schedule and are queued for Google Calendar.',
      to: '/schedule', done: false },
  ]
}

// The demo banner on Home: hidden once dismissed, remembered in localStorage, shown again from Help.
export const DEMO_BANNER_KEY = 'training-optimiser.demoBanner.v1'
const CHANGE = 'training-optimiser:demo-banner'

function storage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null }
}

export function demoBannerHidden(): boolean {
  return storage()?.getItem(DEMO_BANNER_KEY) === 'hidden'
}

export function setDemoBannerHidden(hidden: boolean): void {
  const s = storage()
  if (hidden) s?.setItem(DEMO_BANNER_KEY, 'hidden')
  else s?.removeItem(DEMO_BANNER_KEY)
  window.dispatchEvent(new Event(CHANGE))
}

/** For useSyncExternalStore: re-render when the banner is hidden or shown anywhere in the app. */
export function subscribeDemoBanner(onChange: () => void): () => void {
  window.addEventListener(CHANGE, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGE, onChange)
    window.removeEventListener('storage', onChange)
  }
}
