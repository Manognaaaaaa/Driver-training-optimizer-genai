import { describe, expect, it } from 'vitest'
import { formatInterval, formatPoints, formatRate, intervalVerdict, OUTCOME_LABELS } from './reminders'

describe('reminder formatting', () => {
  it('formats rates and signed points', () => {
    expect(formatRate(0.7243)).toBe('72.4%')
    expect(formatRate(null)).toBe('-')
    expect(formatPoints(0.081)).toBe('+8.1 points')
    expect(formatPoints(-0.02)).toBe('−2.0 points')
    expect(formatPoints(0)).toBe('0.0 points')
  })

  it('formats the 95% interval', () => {
    expect(formatInterval({ difference: 0.081, low: -0.02, high: 0.182, se: 0.05 }))
      .toBe('+8.1 points (95% range −2.0 to +18.2 points)')
  })

  it('explains the interval in plain words', () => {
    expect(intervalVerdict(null, 0.08)).toMatch(/Not enough/)
    expect(intervalVerdict({ difference: 0.09, low: 0.03, high: 0.15, se: 0.03 }, 0.08)).toMatch(/above zero.*inside/)
    expect(intervalVerdict({ difference: 0.04, low: -0.02, high: 0.1, se: 0.03 }, 0.08)).toMatch(/includes zero/)
    expect(intervalVerdict({ difference: 0.2, low: 0.12, high: 0.28, se: 0.04 }, 0.08)).toMatch(/outside/)
  })

  it('labels outcomes for a trainer', () => {
    expect(OUTCOME_LABELS.no_show).toBe('Did not show')
    expect(OUTCOME_LABELS.upcoming).toBe('Not happened yet')
  })
})
