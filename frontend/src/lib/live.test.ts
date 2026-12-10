import { describe, expect, it } from 'vitest'
import { keysFor, parseEvent, toastFor, type LiveEvent } from './live'

const ev = (type: LiveEvent['type'], data: Record<string, unknown> = {}): LiveEvent => ({ id: 1, type, data, at: '' })

describe('live events', () => {
  it('maps events to the queries they make out of date', () => {
    expect(keysFor(ev('sim_advanced'))).toBeNull()
    expect(keysFor(ev('plan_approved'))).toBeNull()
    expect(keysFor(ev('reminders_created'))).toEqual([['reminders']])
    expect(keysFor(ev('alert_changed'))).toContainEqual(['alerts'])
    expect(keysFor(ev('calendar_synced'))).toContainEqual(['calendar-sync', 'outbox'])
    expect(keysFor(ev('disruption_applied'))).toContainEqual(['sessions'])
  })

  it('refreshes only the run while the planner works, and the alerts when it finishes', () => {
    expect(keysFor(ev('planner_progress', { run_id: 7, status: 'running' }))).toEqual([['planner', 'run', 7]])
    const done = keysFor(ev('planner_progress', { run_id: 7, status: 'done' }))
    expect(done).toContainEqual(['planner', 'run', 7])
    expect(done).toContainEqual(['alerts'])
  })

  it('toasts only the moments that matter', () => {
    expect(toastFor(ev('plan_approved', { course: 'First Aid' }))).toMatch(/^First Aid: an option was used/)
    expect(toastFor(ev('alert_changed', { course: 'EV Handling', change: 'opened', notify: true }))).toMatch(/new problem/)
    expect(toastFor(ev('alert_changed', { course: 'EV Handling', change: 'updated', notify: false }))).toBeNull()
    expect(toastFor(ev('sim_advanced'))).toBeNull()
  })

  it('parses only well-formed events', () => {
    expect(parseEvent('{"id":1,"type":"hello","data":{},"at":""}')?.type).toBe('hello')
    expect(parseEvent('not json')).toBeNull()
    expect(parseEvent('{"id":1}')).toBeNull()
  })
})
