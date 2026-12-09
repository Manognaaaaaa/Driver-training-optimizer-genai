import { describe, expect, it } from 'vitest'
import { csvUrl, entityLink, flattenDetails, humanize } from './audit'

describe('audit helpers', () => {
  it('humanizes action names', () => {
    expect(humanize('plan_approved')).toBe('Plan approved')
  })

  it('flattens details into readable lines', () => {
    const lines = flattenDetails({ days: 7, ok: true, codes: ['A', 'B'], changes: { risk_level: ['high', 'medium'] }, none: null })
    expect(lines).toEqual([
      { key: 'Days', value: '7', depth: 0 },
      { key: 'Ok', value: 'yes', depth: 0 },
      { key: 'Codes', value: 'A, B', depth: 0 },
      { key: 'Changes', value: '', depth: 0 },
      { key: 'Risk level', value: 'high, medium', depth: 1 },
      { key: 'None', value: '-', depth: 0 },
    ])
  })

  it('links entries to the right page', () => {
    expect(entityLink({ entity_type: 'alert', entity_id: 3, details: {} })?.to).toBe('/alerts/3')
    expect(entityLink({ entity_type: 'plan', entity_id: 9, details: { alert_id: 3 } })?.to).toBe('/alerts/3')
    expect(entityLink({ entity_type: 'planner_run', entity_id: 5, details: {} })?.to).toBe('/audit-log?run=5')
    expect(entityLink({ entity_type: 'enrollment', entity_id: 5, details: {} })).toBeNull()
  })

  it('builds the CSV link with only the set filters', () => {
    expect(csvUrl({ actor: 'trainer', action: '' })).toMatch(/\/api\/audit\/export\.csv\?actor=trainer$/)
  })
})
