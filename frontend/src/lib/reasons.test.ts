import { describe, expect, it } from 'vitest'
import { reasonText, topReason } from './reasons'

describe('reasonText', () => {
  it('writes each reason in plain English with its numbers', () => {
    expect(reasonText({ code: 'low_show_up', value: 0.62, fleet: 0.81 })).toBe('Show-up is 62%, against 81% across all courses.')
    expect(reasonText({ code: 'seats_short', seats_left: 132, gap: 199 })).toBe(
      'Only 132 seats are left in the year for 199 completions still needed.',
    )
    expect(reasonText({ code: 'behind_pace', attended: 61, pace: 100 })).toContain('61 completions so far, against 100')
    expect(reasonText({ code: 'projected_short', projected: 107, target: 140 })).toContain('Expected by 31 Dec: 107 completions')
    expect(reasonText({ code: 'pool_short', pool_left: 40, gap: 55 })).toContain('Only 40 eligible drivers')
    expect(reasonText({ code: 'pool_tight', pool_left: 66, gap: 62 })).toContain('almost all of them must finish')
  })

  it('never shows an empty sentence for an unknown code', () => {
    expect(reasonText({ code: 'something_new' })).toBe('something new')
  })
})

describe('topReason', () => {
  const behind = { code: 'behind_pace', attended: 61, pace: 100 }
  const showUp = { code: 'low_show_up', value: 0.6, fleet: 0.73 }
  const seats = { code: 'seats_short', seats_left: 40, gap: 52 }

  it('picks the reason that matches the shortfall', () => {
    expect(topReason({ shortfall_type: 'attendance_gap', reasons: [behind, seats, showUp] }))
      .toBe('Drivers are missing sessions: 60% turn up, 73% usual')
    expect(topReason({ shortfall_type: 'capacity_gap', reasons: [behind, showUp, seats] }))
      .toBe('Not enough seats: 40 left for 52 still needed')
    expect(topReason({ shortfall_type: 'pool_gap', reasons: [behind, { code: 'pool_tight', pool_left: 66, gap: 62 }] }))
      .toBe('Running out of drivers: 66 left to train for 62 still needed')
  })

  it('falls back to the most telling reason when there is no shortfall', () => {
    expect(topReason({ shortfall_type: null, reasons: [{ code: 'achieved', attended: 150, target: 140 }] }))
      .toBe('Target met: 150 done against 140')
    expect(topReason({ shortfall_type: null, reasons: [{ code: 'ahead_of_pace', attended: 90, pace: 80 }] }))
      .toBe('Ahead of pace: 90 done, 80 expected by now')
    expect(topReason({ shortfall_type: null, reasons: [{ code: 'something_new' }] })).toBe('something new')
  })

  it('is null with no reasons', () => {
    expect(topReason({ shortfall_type: null, reasons: [] })).toBeNull()
  })
})
