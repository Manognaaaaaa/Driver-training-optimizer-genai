import { describe, expect, it } from 'vitest'
import { daysBefore, relativeDay, weekFeed } from './activity'
import type { AuditRow } from './audit'

const NOW = '2026-05-21T09:00:00'
let nextId = 1
const row = (action: string, day: string, details: Record<string, unknown> = {}): AuditRow => ({
  id: nextId++, actor: 'trainer', action, entity_type: null, entity_id: null, details,
  sim_time: `${day}T00:00:00`, created_at: '2026-12-10T08:00:00',
})

describe('relativeDay', () => {
  it('counts against the demo date', () => {
    expect(relativeDay('2026-05-21', NOW)).toBe('today')
    expect(relativeDay('2026-05-20', NOW)).toBe('yesterday')
    expect(relativeDay('2026-05-18', NOW)).toBe('3 days ago')
  })

  it('gives the start date for the API filter', () => {
    expect(daysBefore(NOW, 6)).toBe('2026-05-15')
    expect(daysBefore('2026-03-02T09:00:00', 3)).toBe('2026-02-27')
  })
})

describe('weekFeed', () => {
  const courses = new Map([[7, 'First Aid']])

  it('writes one plain sentence per action', () => {
    const feed = weekFeed([
      row('plan_approved', '2026-05-21', { alert_id: 7, sessions_created: 3, bookings: 41, moves: 0 }),
      row('disruption_applied', '2026-05-20', { cancelled_sessions: 2, cancelled_bookings: 14, absences: 0 }),
      row('reminders_sent', '2026-05-16', { treatment: 24 }),
    ], courses, NOW)
    expect(feed.map((f) => [f.kind, f.text, f.ago])).toEqual([
      ['option', 'You chose an option for First Aid: 3 sessions and 41 bookings added.', 'today'],
      ['report', 'A problem report was applied: 2 sessions cancelled, 14 bookings cancelled.', 'yesterday'],
      ['reminders', 'Reminders sent to 24 drivers.', '5 days ago'],
    ])
  })

  it('groups new sessions per day and leaves out the ones an option added', () => {
    const feed = weekFeed([
      row('session_created', '2026-05-19', { source: 'manual' }),
      row('session_created', '2026-05-19'),
      row('session_created', '2026-05-19', { source: 'plan' }),
      row('session_created', '2026-05-18'),
    ], courses, NOW)
    expect(feed.map((f) => [f.text, f.day])).toEqual([
      ['2 sessions added.', '2026-05-19'],
      ['1 session added.', '2026-05-18'],
    ])
  })

  it('drops anything older than 7 days or with no demo date, and handles missing details', () => {
    const old = row('plan_approved', '2026-05-14', { alert_id: 7 })
    const undated = { ...row('reminders_sent', '2026-05-21', { treatment: 3 }), sim_time: null }
    const plain = row('plan_approved', '2026-05-15', { alert_id: 99 })
    const quiet = row('disruption_applied', '2026-05-15')
    const feed = weekFeed([old, undated, plain, quiet], courses, NOW)
    expect(feed.map((f) => f.text)).toEqual([
      'A problem report was applied. Nothing had to be cancelled.',
      'You chose an option for a course.',
    ])
  })

  it('shows at most 8 items, newest first', () => {
    const rows = Array.from({ length: 12 }, (_, i) => row('reminders_sent', `2026-05-${String(15 + (i % 7)).padStart(2, '0')}`, { treatment: i + 1 }))
    const feed = weekFeed(rows, courses, NOW)
    expect(feed).toHaveLength(8)
    expect(feed[0].day).toBe('2026-05-21')
  })
})
