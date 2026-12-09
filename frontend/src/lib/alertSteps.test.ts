import { describe, expect, it } from 'vitest'
import { alertSteps, currentStep } from './alertSteps'

const states = (status: Parameters<typeof currentStep>[0]['status'], approved?: unknown) =>
  alertSteps({ status, details: approved ? { approved } : {} }).steps.map((s) => s.state)

describe('alertSteps', () => {
  it('marks the step the alert is on', () => {
    expect(states('open')).toEqual(['current', 'todo', 'todo', 'todo'])
    expect(states('planning')).toEqual(['done', 'current', 'todo', 'todo'])
    expect(states('plans_ready')).toEqual(['done', 'done', 'current', 'todo'])
    expect(states('approved')).toEqual(['done', 'done', 'done', 'done'])
  })

  it('goes back to the start after a rejection', () => {
    expect(states('rejected')).toEqual(['current', 'todo', 'todo', 'todo'])
    expect(currentStep({ status: 'rejected', details: {} }).hint).toContain('Generate new ones')
  })

  it('tells a resolved alert with and without an approved plan apart', () => {
    expect(states('resolved', { plan_id: 1 })).toEqual(['done', 'done', 'done', 'done'])
    expect(states('resolved')).toEqual(['done', 'todo', 'todo', 'todo'])
  })
})
