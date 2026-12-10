import { describe, expect, it } from 'vitest'
import { optionUsedToast, reportSavedToast } from './toasts'

describe('toast wording', () => {
  it('says what happened, then the result', () => {
    expect(optionUsedToast({ sessions_created: 4, bookings: 48 })).toBe('Option used. 4 sessions and 48 bookings added.')
    expect(optionUsedToast({ sessions_created: 0, bookings: 0, moves: 3 })).toBe('Option used. 3 drivers moved.')
    expect(reportSavedToast(1)).toBe('Report saved with 1 item. Check it below, then confirm.')
  })
})
