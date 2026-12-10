import { describe, expect, it } from 'vitest'
import { byUrgency, toView } from './courses'

describe('byUrgency', () => {
  it('puts behind first, then watch, too early, on track and met, keeping ties in place', () => {
    const rows = [
      { name: 'A', risk_level: 'low' as const },
      { name: 'B', risk_level: 'achieved' as const },
      { name: 'C', risk_level: 'high' as const },
      { name: 'D', risk_level: 'insufficient_data' as const },
      { name: 'E', risk_level: 'medium' as const },
      { name: 'F', risk_level: 'high' as const },
    ]
    expect(byUrgency(rows).map((r) => r.name)).toEqual(['C', 'F', 'E', 'D', 'A', 'B'])
    expect(rows[0].name).toBe('A')
  })
})

describe('toView', () => {
  it('shows the table only for ?view=table', () => {
    expect(toView('table')).toBe('table')
    expect(toView(null)).toBe('cards')
    expect(toView('cards')).toBe('cards')
    expect(toView('nonsense')).toBe('cards')
  })
})
