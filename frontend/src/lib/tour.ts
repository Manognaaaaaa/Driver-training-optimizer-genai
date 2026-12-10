// The first-visit tour: its steps and the "already seen" flag in localStorage.
import { W } from './wording'

export const TOUR_KEY = 'training-optimiser.tour.v1'

export interface TourStep {
  /** The data-tour value of the element to point at. */
  target: string
  title: string
  text: string
}

export const TOUR_STEPS: TourStep[] = [
  { target: 'home', title: W.home, text: 'Home shows what needs you today and how every course is doing against its yearly target.' },
  { target: 'problems', title: W.problems, text: 'Courses that are falling behind wait here until you choose how to fix them.' },
  { target: 'option', title: 'An option', text: `Each option is one way to fix a problem; pick the one you like and press “${W.useOption}”.` },
  { target: 'report', title: W.reportAProblem, text: 'If a trainer is sick or a room is closed, tell the app here in your own words and it works out what changes.' },
  { target: 'demo', title: W.demo, text: 'Move the demo date forward to watch the year unfold and new problems appear.' },
]

function storage(): Storage | null {
  try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null }
}

export function tourSeen(): boolean {
  return storage()?.getItem(TOUR_KEY) === 'done'
}

export function markTourSeen(): void {
  storage()?.setItem(TOUR_KEY, 'done')
}
