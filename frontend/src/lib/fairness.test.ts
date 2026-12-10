import { describe, expect, it } from 'vitest'
import { allRows, chartRows, fairnessSummary, formatRatio } from './fairness'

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

describe('fairnessSummary', () => {
  const row = (group: string, ratio: number | null, flag = false) =>
    ({ group, burden: 1, pool: 1, burden_share: null, pool_share: null, ratio, flag })

  it('names the group that carries more than its share', () => {
    expect(fairnessSummary([
      { ...row('day', 0.8), type: 'shift' },
      { ...row('rotating', 1.6, true), type: 'shift' },
    ])).toBe('Rotating-shift drivers carry more changes than their share.')
  })

  it('joins two groups and counts the rest', () => {
    const rows = [
      { ...row('night', 1.4, true), type: 'shift' as const },
      { ...row('Jebel Ali', 1.9, true), type: 'depot' as const },
    ]
    expect(fairnessSummary(rows)).toBe('Drivers at Jebel Ali and night-shift drivers carry more changes than their share.')
    expect(fairnessSummary([...rows, { ...row('indian', 1.3, true), type: 'nationality' }]))
      .toBe('Drivers at Jebel Ali, night-shift drivers and 1 more group carry more changes than their share.')
  })

  it('says when everything is fair, or when there is nothing yet', () => {
    expect(fairnessSummary(allRows({ shift: [row('day', 1.1)], depot: [row('Al Quoz', 0.9)], nationality: [] })))
      .toBe('Changes are shared fairly across every group.')
    expect(fairnessSummary([{ ...row('day', null), type: 'shift' }])).toMatch(/nothing to compare/)
    expect(fairnessSummary([])).toMatch(/nothing to compare/)
  })
})
