import { describe, expect, it } from 'vitest'
import { followedByText, followsText } from './alertChain'

describe('alert chain text', () => {
  it('names the alert this one follows and when it was approved', () => {
    const details = { follows: { alert_id: 12, approved_at: '2026-05-03T00:00:00', plan_id: 4, p_hit_at_approval: 0.1, p_hit_now: 0.12 } }
    expect(followsText({ details })).toBe('Follows alert #12, approved 3 May, not enough')
  })

  it('says nothing for an ordinary alert', () => {
    expect(followsText({ details: {} })).toBeNull()
    expect(followedByText({ details: {} })).toBeNull()
  })

  it('links a closed alert to the one that followed it', () => {
    expect(followedByText({ details: { closed_as: 'approved_insufficient', followed_by: 15 } }))
      .toBe('Plan was not enough, followed by alert #15')
  })
})
