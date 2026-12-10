// The four steps of an alert's life, for the stepper at the top of the alert page.
import type { Alert } from './tracking'

export type StepState = 'done' | 'current' | 'todo'
export interface Step { label: string; state: StepState; hint?: string }

const LABELS = ['Spotted', 'Finding options', 'Options ready', 'Option in use'] as const

/** Which step the alert is on (0 to 3), and a one-line hint for that step. */
export function currentStep(a: Pick<Alert, 'status'> & { details: Record<string, unknown> }): { index: number; hint: string } {
  switch (a.status) {
    case 'open': return { index: 0, hint: 'Next: find options.' }
    case 'rejected': return { index: 0, hint: 'The options were turned down. Find new ones.' }
    case 'no_valid_plans': return { index: 0, hint: 'No option passed the booking rules. Try again later or change the schedule by hand.' }
    case 'planning': return { index: 1, hint: 'The AI and the scheduler are working. This takes about half a minute.' }
    case 'plans_ready': return { index: 2, hint: 'Compare the options below and choose one.' }
    case 'approved': return { index: 3, hint: 'The schedule was changed. The expected total is checked again every week.' }
    case 'resolved': return a.details.approved
      ? { index: 3, hint: 'Solved.' }
      : { index: 0, hint: 'Solved: the course got back on track without an option.' }
  }
}

export function alertSteps(a: Parameters<typeof currentStep>[0]): { steps: Step[]; hint: string } {
  const { index, hint } = currentStep(a)
  const finished = a.status === 'approved' || a.status === 'resolved'
  return {
    hint,
    steps: LABELS.map((label, i) => ({
      label,
      state: i < index || (finished && i === index) ? 'done' : i === index ? 'current' : 'todo',
    })),
  }
}

/** The four steps on the Problem page, in a manager's words. */
export const PROBLEM_STEPS = ['Spotted', 'Options ready', 'You choose', 'Schedule updated'] as const

/**
 * Where a problem is, for the StepBar: `current` is the index of the step happening now (4 = all done), plus one
 * line on what happens next.
 */
export function problemStep(a: Pick<Alert, 'status'> & { details: Record<string, unknown> }): { current: number; hint: string } {
  switch (a.status) {
    case 'open': return { current: 1, hint: 'Next: ask the app for options.' }
    case 'rejected': return { current: 1, hint: 'The options were turned down. Ask for new ones.' }
    case 'no_valid_plans': return { current: 1, hint: 'No option passed the booking rules. Try again later.' }
    case 'planning': return { current: 1, hint: 'The app is making options. This takes about a minute.' }
    case 'plans_ready': return { current: 2, hint: 'Compare the options below and choose one.' }
    case 'approved': return { current: 4, hint: 'The schedule was updated. The app checks this course again every week.' }
    case 'resolved': return a.details.approved
      ? { current: 4, hint: 'Solved.' }
      : { current: 4, hint: 'Solved: the course got back on track without an option.' }
  }
}
