import { describe, expect, it } from 'vitest'
import { attentionItems } from './attention'
import type { Disruption } from './disruptions'
import type { Alert } from './tracking'

const alert = (id: number, status: Alert['status'], risk: Alert['risk_level'] = 'high'): Alert => ({
  id, course_id: id, course_code: 'FA', course_name: `Course ${id}`, status, risk_level: risk,
  shortfall_type: 'capacity_gap', stale: false, details: { projected: 168.4, target: 260 },
  opened_at: '2026-03-01T00:00:00', updated_at: '2026-05-21T00:00:00', resolved_at: null, age_days: 80,
  has_message: true,
})

const disruption = { id: 9, raw_text: 'Quoz A is closed this Thursday' } as Disruption

describe('attentionItems', () => {
  it('puts decisions first, then checks, then alerts with no plans', () => {
    const items = attentionItems([alert(1, 'plans_ready')], [alert(2, 'open', 'medium')], [disruption])
    expect(items.map((i) => i.kind)).toEqual(['decide', 'check', 'plan'])
    expect(items[0]).toMatchObject({ title: 'Course 1: options ready', to: '/action-needed/1', tone: 'danger', action: 'See options' })
    expect(items[0].detail).toContain('expected 168 of 260')
    expect(items[1]).toMatchObject({ to: '/report?open=9', detail: '"Quoz A is closed this Thursday"' })
    expect(items[2]).toMatchObject({ tone: 'warning', action: 'Find options' })
  })

  it('is empty when nothing waits', () => {
    expect(attentionItems([], [], [])).toEqual([])
  })
})
