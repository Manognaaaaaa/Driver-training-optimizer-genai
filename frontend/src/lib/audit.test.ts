import { describe, expect, it } from 'vitest'
import { csvUrl, entityLink, flattenDetails, groupRuns, humanize } from './audit'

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
    expect(entityLink({ entity_type: 'alert', entity_id: 3, details: {} })?.to).toBe('/action-needed/3')
    expect(entityLink({ entity_type: 'plan', entity_id: 9, details: { alert_id: 3 } })?.to).toBe('/action-needed/3')
    expect(entityLink({ entity_type: 'planner_run', entity_id: 5, details: {} })?.to).toBe('/activity?run=5')
    expect(entityLink({ entity_type: 'enrollment', entity_id: 5, details: {} })).toBeNull()
  })

  it('builds the CSV link with only the set filters', () => {
    expect(csvUrl({ actor: 'trainer', action: '' })).toMatch(/\/api\/audit\/export\.csv\?actor=trainer$/)
  })
})

describe('groupRuns', () => {
  const row = (id: number, action: string) => ({ id, actor: 'trainer', action, entity_type: 'enrollment', entity_id: id,
    details: {}, sim_time: '2026-05-21T00:00:00', created_at: '' })
  it('groups 3 or more identical rows in a row and keeps the rest', () => {
    const rows = [row(1, 'plan_approved'), row(2, 'enrollment_created'), row(3, 'enrollment_created'), row(4, 'enrollment_created'),
      row(5, 'session_created'), row(6, 'session_created')]
    const items = groupRuns(rows)
    expect(items.map((i) => i.kind)).toEqual(['row', 'group', 'row', 'row'])
    expect(items[1]).toMatchObject({ kind: 'group', key: 2 })
    expect(items[1].kind === 'group' && items[1].rows.length).toBe(3)
  })
})
