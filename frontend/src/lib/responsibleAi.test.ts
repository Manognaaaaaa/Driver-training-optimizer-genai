import { describe, expect, it } from 'vitest'
import { formatTarget, formatValue, type Metric } from './responsibleAi'

const base: Metric = {
  key: 'x', label: 'X', value: 0.97, n: 40, unit: 'rate', target: 0.95, direction: 'min', status: 'green', note: null, link: null,
}

describe('responsible AI helpers', () => {
  it('formats values by unit', () => {
    expect(formatValue(base)).toMatch(/97/)
    expect(formatValue({ ...base, unit: 'count', value: 0 })).toBe('0')
    expect(formatValue({ ...base, value: null })).toBe('-')
  })

  it('states the target in words', () => {
    expect(formatTarget(base)).toMatch(/^Target: at least 95/)
    expect(formatTarget({ ...base, unit: 'count', target: 0, direction: 'max' })).toBe('Target: 0')
    expect(formatTarget({ ...base, target: 0.1, direction: 'max' })).toMatch(/^Target: at most 10/)
  })
})
