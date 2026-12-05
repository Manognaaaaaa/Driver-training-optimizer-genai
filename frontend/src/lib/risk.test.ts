import { describe, expect, it } from 'vitest'
import { RISK_LABELS, RISK_ORDER, RISK_TONES, SHORTFALL_LABELS, hitChance, isAtRisk } from './risk'

describe('risk helpers', () => {
  it('has a label and colour for every risk level', () => {
    for (const level of RISK_ORDER) {
      expect(RISK_LABELS[level]).toBeTruthy()
      expect(RISK_TONES[level]).toBeTruthy()
    }
    expect(Object.keys(SHORTFALL_LABELS)).toEqual(['capacity_gap', 'attendance_gap', 'pool_gap'])
  })

  it('treats only medium and high as at risk', () => {
    expect(isAtRisk('high')).toBe(true)
    expect(isAtRisk('medium')).toBe(true)
    expect(isAtRisk('low')).toBe(false)
    expect(isAtRisk('insufficient_data')).toBe(false)
  })

  it('words the chance of hitting the target', () => {
    expect(hitChance(0.99)).toBe('Very likely')
    expect(hitChance(0.85)).toBe('Likely')
    expect(hitChance(0.8)).toBe('Uncertain')
    expect(hitChance(0.5)).toBe('Uncertain')
    expect(hitChance(0.2)).toBe('Unlikely')
    expect(hitChance(0)).toBe('Very unlikely')
  })
})
