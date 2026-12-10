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
  it('orders: options ready, then reports to check, then no workable option, then no options yet', () => {
    const items = attentionItems([alert(1, 'plans_ready')], [alert(2, 'open', 'medium')], [disruption], [alert(3, 'no_valid_plans')])
    expect(items.map((i) => i.kind)).toEqual(['decide', 'check', 'stuck', 'plan'])
    expect(items.map((i) => i.status)).toEqual(['plans_ready', 'needs_check', 'no_plans', 'needs_plans'])
    expect(items.map((i) => i.action)).toEqual(['Choose an option', 'Check report', 'Try again', 'Find options'])
  })

  it('writes one sentence a manager can act on', () => {
    const [ready, check, stuck, open] = attentionItems(
      [alert(1, 'plans_ready')], [alert(2, 'open', 'medium')], [disruption], [alert(3, 'no_valid_plans')], new Map([[1, 3]]),
    )
    expect(ready).toMatchObject({ title: 'Course 1 is behind. 3 options ready. Choose one.', to: '/action-needed/1', tone: 'danger', courseId: 1 })
    expect(ready.detail).toBe('Expected by 31 Dec: 168 of 260.')
    expect(check).toMatchObject({ title: 'A problem report is waiting: "Quoz A is closed this Thursday"', to: '/report?open=9' })
    expect(check.courseId).toBeUndefined()
    expect(stuck.title).toBe('Course 3 is behind. No option worked under the booking rules.')
    expect(open).toMatchObject({ title: 'Course 2 needs watching. No options yet.', tone: 'warning' })
  })

  it('says "Options ready" when the number is not known, and "1 option" for one', () => {
    expect(attentionItems([alert(1, 'plans_ready')], [], [])[0].title).toBe('Course 1 is behind. Options ready. Choose one.')
    expect(attentionItems([alert(1, 'plans_ready')], [], [], [], new Map([[1, 1]]))[0].title).toContain('1 option ready.')
  })

  it('puts the most urgent of several decisions in the order given', () => {
    const items = attentionItems([alert(1, 'plans_ready'), alert(4, 'plans_ready', 'medium')], [], [])
    expect(items.map((i) => i.key)).toEqual(['alert-1', 'alert-4'])
  })

  it('is empty when nothing waits', () => {
    expect(attentionItems([], [], [])).toEqual([])
  })
})
