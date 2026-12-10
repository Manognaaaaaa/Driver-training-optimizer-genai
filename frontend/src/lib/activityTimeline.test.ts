import { describe, expect, it } from 'vitest'
import { findBanned } from '../../scripts/jargon_lib'
import type { AuditRow } from './audit'
import {
  KIND_ACTIONS, WHO_LABEL, actorFilter, dayLabel, filterRows, groupSentence, kindOf, sentence, stepLabel, stepSummary,
  toTimeline, whoOf,
} from './activityTimeline'

let nextId = 1000
const row = (action: string, over: Partial<AuditRow> = {}): AuditRow => ({
  id: nextId--, actor: 'system', action, entity_type: null, entity_id: null, details: {},
  sim_time: '2026-05-19T00:00:00', created_at: '2026-12-10T10:00:00', ...over,
})

const NOW = '2026-05-19T09:00:00'

describe('who did it', () => {
  it('maps the actor to a plain name', () => {
    expect(WHO_LABEL[whoOf(row('plan_approved', { actor: 'trainer' }))]).toBe('You')
    expect(WHO_LABEL[whoOf(row('advance', { actor: 'simulator' }))]).toBe('Demo clock')
    expect(WHO_LABEL[whoOf(row('alert_opened'))]).toBe('The app')
    expect(WHO_LABEL[whoOf(row('alert_explained', { actor: 'agent' }))]).toBe('The AI')
  })

  it('counts AI work logged by the app as the AI', () => {
    for (const a of ['strategies_generated', 'plans_ranked', 'alert_explained', 'reminders_sent', 'planner_run_finished']) {
      expect(whoOf(row(a)), a).toBe('ai')
    }
    expect(whoOf(row('plans_solved'))).toBe('app')
  })

  it('narrows the server query only when one actor covers the chip', () => {
    expect(actorFilter('you')).toBe('trainer')
    expect(actorFilter('clock')).toBe('simulator')
    expect(actorFilter('ai')).toBe('')
    expect(actorFilter(null)).toBe('')
  })
})

describe('kinds and filters', () => {
  it('puts each action in one kind', () => {
    expect(kindOf('plan_approved')).toBe('problems')
    expect(kindOf('weekly_booking')).toBe('schedule')
    expect(kindOf('reminders_sent')).toBe('reminders')
    expect(kindOf('reset')).toBe('demo')
    expect(kindOf('something_new')).toBeNull()
    const all = Object.values(KIND_ACTIONS).flatMap((s) => [...s])
    expect(new Set(all).size).toBe(all.length)
  })

  it('filters by who and by kind together', () => {
    const rows = [row('advance', { actor: 'simulator' }), row('reminders_sent'), row('plans_solved'), row('plan_approved', { actor: 'trainer' })]
    expect(filterRows(rows, 'ai', null).map((r) => r.action)).toEqual(['reminders_sent'])
    expect(filterRows(rows, null, 'problems').map((r) => r.action)).toEqual(['plans_solved', 'plan_approved'])
    expect(filterRows(rows, 'you', 'demo')).toEqual([])
    expect(filterRows(rows, null, null)).toHaveLength(4)
  })
})

describe('sentences', () => {
  const courses = new Map([[7, 'First Aid']])
  const cases: [AuditRow, string][] = [
    [row('driver_absence', { details: { days: 3, category: 'sick' } }), 'A driver was marked away for 3 days (sick).'],
    [row('session_completed', { details: { booked: 10, attended: 8 } }), 'A session took place: 8 of 10 drivers turned up.'],
    [row('enrollment_created', { details: { employee_code: 'D0042' } }), 'Driver D0042 was booked onto a session.'],
    [row('alert_updated', { entity_type: 'alert', entity_id: 7, details: { projected: [150, 142.4] } }),
      'A problem for First Aid changed: expected to finish went from 150 to 142.'],
    [row('weekly_booking', { details: { bookings: 48 } }), '48 drivers were booked for the coming weeks.'],
    [row('reminders_sent', { details: { treatment: 12 } }), 'Reminders were sent to 12 drivers who might miss a session.'],
    [row('disruption_applied', { details: { cancelled_sessions: 2 } }), 'A problem report was applied: 2 sessions cancelled.'],
    [row('alert_status_changed', { entity_type: 'alert', entity_id: 7, details: { old: 'open', new: 'planning' } }),
      'A problem for First Aid went from “Needs options” to “Finding options”.'],
    [row('advance', { details: { days: 7, sessions_completed: 12 } }), 'The demo date moved on 7 days: 12 sessions took place.'],
    [row('session_created', { details: { source: 'manual' } }), 'A new session was added.'],
    [row('strategies_generated', { actor: 'agent', details: { specs: 5, valid: 4, source: 'llm' } }), 'The AI suggested 5 ideas, 4 of them usable.'],
    [row('plans_solved', { details: { plans: 6, valid: 5 } }), 'The scheduler turned the ideas into 6 options; 5 follow every booking rule.'],
    [row('plans_ranked', { details: { picked: [{}, {}, {}] } }), 'The best 3 options were picked to show you.'],
    [row('planner_run_started', { details: { alert_id: 7 } }), 'Started looking for options for First Aid.'],
    [row('planner_run_finished', { details: { valid_plans: 1 } }), 'Finished looking for options: 1 workable option found.'],
    [row('alert_opened', { entity_type: 'alert', entity_id: 7, details: { projected: 168, target: 260 } }),
      'A new problem was found for First Aid: about 168 of 260 drivers expected to finish by 31 Dec.'],
    [row('alert_explained', { actor: 'agent', details: { source: 'llm' } }), 'The AI wrote the message explaining a problem.'],
    [row('seed', { details: { sessions: 120, bookings: 900 } }), 'The demo year was set up with 120 sessions and 900 bookings.'],
    [row('reset'), 'The demo started over from 1 January.'],
    [row('plan_approved', { actor: 'trainer', details: { alert_id: 7, sessions_created: 3, bookings: 41 } }),
      'You chose an option for First Aid: 3 sessions and 41 bookings added.'],
    [row('calendar_synced', { details: { done: 0, dry_run: 4, failed: 0 } }), 'Google Calendar was updated: 4 changes logged in practice mode.'],
    [row('brand_new_thing'), 'Brand new thing.'],
  ]

  it.each(cases)('%#: reads as a sentence', (r, text) => {
    expect(sentence(r, courses)).toBe(text)
  })

  it('never uses a banned word', () => {
    for (const [r] of cases) expect(findBanned(sentence(r, courses)), r.action).toEqual([])
  })

  it('collapses repeats into one count', () => {
    const booked = Array.from({ length: 48 }, () => row('enrollment_created'))
    expect(groupSentence(booked)).toBe('48 drivers booked.')
    const done = [row('session_completed', { details: { booked: 10, attended: 8 } }), row('session_completed', { details: { booked: 5, attended: 5 } })]
    expect(groupSentence(done)).toBe('2 sessions took place: 13 of 15 drivers turned up.')
    expect(groupSentence([row('reset'), row('reset'), row('reset')])).toBe('The demo started over from 1 January (3 times).')
  })
})

describe('toTimeline', () => {
  it('labels days against the demo date', () => {
    expect(dayLabel('2026-05-19', NOW)).toBe('Today')
    expect(dayLabel('2026-05-18', NOW)).toBe('Yesterday')
    expect(dayLabel('2026-05-11', NOW)).toBe('Mon 11 May')
    expect(dayLabel('', NOW)).toBe('Date not known')
  })

  it('groups by demo day, newest first, and collapses repeated rows', () => {
    const rows = [
      row('plan_approved', { actor: 'trainer', sim_time: '2026-05-19T10:30:00', details: { bookings: 3 } }),
      ...Array.from({ length: 3 }, () => row('enrollment_created', { actor: 'trainer', entity_type: 'enrollment', sim_time: '2026-05-19T10:30:00' })),
      row('advance', { actor: 'simulator', sim_time: '2026-05-18T00:00:00', details: { days: 1 } }),
      row('planner_run_finished', { entity_type: 'planner_run', entity_id: 9, sim_time: '2026-05-11T00:00:00' }),
    ]
    const days = toTimeline(rows, NOW)
    expect(days.map((d) => d.label)).toEqual(['Today', 'Yesterday', 'Mon 11 May'])
    expect(days[0].entries.map((e) => e.text)).toEqual(['You chose an option for a course: 3 bookings added.', '3 drivers booked.'])
    expect(days[0].entries[0]).toMatchObject({ who: 'you', icon: 'chosen', time: '10:30' })
    expect(days[0].entries[1].rows).toHaveLength(3)
    expect(days[1].entries[0]).toMatchObject({ who: 'clock', icon: 'clock', time: null })
    expect(days[2].entries[0]).toMatchObject({ who: 'ai', runId: 9 })
  })
})

describe('run steps', () => {
  it('gives each step a plain name and plain summary', () => {
    expect(stepLabel('round1', 'LLM round 1: strategies proposed')).toBe('AI is suggesting ideas')
    expect(stepLabel('ranking', 'Pareto ranking')).toBe('Picking the best 3')
    expect(stepLabel('mystery', 'Solver ran')).toBe('Scheduler ran')
    const s = stepSummary('9 candidate plans; kept 3. Counts only, no names, ids or nationality, sent to the strategist. 1200 tokens.')
    expect(findBanned(s)).toEqual([])
  })
})

describe('one group per day', () => {
  it('merges a demo day that comes back later in the list, newest day first', () => {
    const days = toTimeline([
      row('advance', { actor: 'simulator', sim_time: '2026-05-16T00:00:00' }),
      row('alert_opened', { sim_time: '2026-05-10T00:00:00' }),
      row('session_completed', { sim_time: '2026-05-16T00:00:00' }),
    ], NOW)
    expect(days.map((d) => d.day)).toEqual(['2026-05-16', '2026-05-10'])
    expect(days[0].entries).toHaveLength(2)
  })
})
