import { describe, expect, it } from 'vitest'
import { friendlyMessage } from './api'

describe('friendlyMessage', () => {
  it('keeps the API sentence when there is one', () => {
    expect(friendlyMessage(409, { detail: 'This plan no longer fits the schedule.', code: 'plan_stale' }))
      .toBe('This plan no longer fits the schedule.')
  })

  it('never shows a status, a code or a raw validation list', () => {
    const cases = [
      friendlyMessage(0, null),
      friendlyMessage(500, 'Internal Server Error'),
      friendlyMessage(502, null),
      friendlyMessage(404, { detail: 'not_found' }),
      friendlyMessage(400, null),
      friendlyMessage(422, { detail: [{ loc: ['body', 'max_sessions_per_week'], msg: 'Input should be greater than 0' }] }),
    ]
    for (const m of cases) {
      expect(m).not.toMatch(/\b(4|5)\d\d\b|not_found|_/)
      expect(m.endsWith('.')).toBe(true)
    }
    expect(cases[5]).toBe('Please check max sessions per week: Input should be greater than 0.')
  })
})
