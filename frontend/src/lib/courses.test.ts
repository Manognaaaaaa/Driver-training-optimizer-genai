import { describe, expect, it } from 'vitest'
import type { Alert } from './tracking'
import { byUrgency, courseSentence, toView, usedOptions } from './courses'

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

const alert = (id: number, approved?: Record<string, unknown> | null) =>
  ({ id, details: approved === undefined ? {} : { approved } }) as unknown as Alert

describe('usedOptions', () => {
  it('lists only problems where an option was used, newest first, with plain titles and the chance before and after', () => {
    const list = usedOptions([
      alert(1, { tag: 'Fewest changes', at: '2026-03-02T09:00:00', p_hit_before: 0.1, p_hit_after: 0.6 }),
      alert(2),
      alert(3, null),
      alert(4, { tag: 'Highest chance of hitting target', at: '2026-05-14T09:00:00', p_hit_before: 0.05, p_hit_after: 0.92 }),
      alert(5, { tag: null, at: '2026-04-01T09:00:00', p_hit_before: 0.2, p_hit_after: 0.3 }),
    ])
    expect(list).toEqual([
      { alertId: 4, title: 'Best chance', at: '2026-05-14T09:00:00', before: 0.05, after: 0.92 },
      { alertId: 5, title: 'An option', at: '2026-04-01T09:00:00', before: 0.2, after: 0.3 },
      { alertId: 1, title: 'Fewest changes', at: '2026-03-02T09:00:00', before: 0.1, after: 0.6 },
    ])
  })

  it('skips an option record with no date', () => {
    expect(usedOptions([alert(1, { tag: 'Fairest' })])).toEqual([])
    expect(usedOptions([])).toEqual([])
  })
})

describe('courseSentence', () => {
  const c = { attended: 60, target: 140, projected: 127.6 }
  it('says where the course stands in plain words', () => {
    expect(courseSentence({ ...c, risk_level: 'high' })).toBe('60 of 140 drivers have done this course this year, and it is likely to fall short: about 128 by 31 Dec.')
    expect(courseSentence({ ...c, risk_level: 'low' })).toBe('60 of 140 drivers have done this course this year. It is on track for about 128 by 31 Dec.')
    expect(courseSentence({ ...c, risk_level: 'insufficient_data' })).toContain('too early to tell')
    expect(courseSentence({ ...c, attended: 150, risk_level: 'achieved' })).toBe('Target met: 150 of 140 drivers have done this course this year.')
  })
})
