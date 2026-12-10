import { describe, expect, it } from 'vitest'
import { reasonText } from './reasons'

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
