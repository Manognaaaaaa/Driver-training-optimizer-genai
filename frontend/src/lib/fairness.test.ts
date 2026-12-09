import { describe, expect, it } from 'vitest'
import { chartRows, formatRatio } from './fairness'

describe('fairness helpers', () => {
  it('formats ratios', () => {
    expect(formatRatio(1.1509)).toBe('1.15x')
    expect(formatRatio(null)).toBe('-')
  })

  it('keeps groups with a ratio, largest first', () => {
    const rows = chartRows([
      { group: 'day', burden: 2, pool: 60, burden_share: 0.25, pool_share: 0.6, ratio: 0.42, flag: false },
      { group: 'night', burden: 6, pool: 30, burden_share: 0.75, pool_share: 0.3, ratio: 2.5, flag: true },
      { group: 'rotating', burden: 0, pool: 0, burden_share: null, pool_share: null, ratio: null, flag: false },
    ])
    expect(rows.map((r) => r.group)).toEqual(['Night', 'Day'])
    expect(rows[0].flag).toBe(true)
  })
})
