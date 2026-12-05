import { describe, expect, it } from 'vitest'
import { FILL_COLORS, fillLevel } from './fill'

describe('fillLevel', () => {
  it('maps fill rates to levels', () => {
    expect(fillLevel(0, 'scheduled')).toBe('low')
    expect(fillLevel(0.49, 'scheduled')).toBe('low')
    expect(fillLevel(0.5, 'scheduled')).toBe('medium')
    expect(fillLevel(0.99, 'completed')).toBe('medium')
    expect(fillLevel(1, 'scheduled')).toBe('full')
    expect(fillLevel(1.2, 'scheduled')).toBe('full')
  })

  it('shows cancelled sessions as cancelled whatever the fill rate', () => {
    expect(fillLevel(1, 'cancelled')).toBe('cancelled')
    expect(fillLevel(0, 'cancelled')).toBe('cancelled')
  })

  it('has a colour for every level', () => {
    for (const level of ['low', 'medium', 'full', 'cancelled'] as const) {
      expect(FILL_COLORS[level].bg).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
})
