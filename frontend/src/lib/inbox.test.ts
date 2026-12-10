import { describe, expect, it } from 'vitest'
import { actionText, ageText, calendarLink, chanceChange, chanceNote, changes, fairnessText, gainText, plural, tagLine } from './inbox'

describe('inbox helpers', () => {
  it('formats the chance before and after as percentages', () => {
    expect(chanceChange(0.243, 0.709)).toBe('24% → 71%')
    expect(chanceChange(0, 1)).toBe('0% → 100%')
  })

  it('formats the gain with one decimal and a sign', () => {
    expect(gainText(14.24)).toBe('+14.2')
    expect(gainText(0)).toBe('0')
  })

  it('counts changes as moves plus bookings', () => {
    expect(changes({ n_moves: 2, n_enrolls: 22 })).toBe(24)
  })

  it('words the age of an alert', () => {
    expect(ageText(0)).toBe('today')
    expect(ageText(1)).toBe('1 day')
    expect(ageText(9)).toBe('9 days')
    expect(ageText(21)).toBe('3 weeks')
  })

  it('joins extra tags after the main tag', () => {
    expect(tagLine({ tag: 'Highest chance of hitting target', extra_tags: ['Fairest'] }))
      .toBe('Highest chance of hitting target · Fairest')
    expect(tagLine({ tag: 'Fewest changes', extra_tags: [] })).toBe('Fewest changes')
  })

  it('words fairness and actions', () => {
    expect(fairnessText(0)).toBe('No group affected')
    expect(fairnessText(3)).toBe('At most 3 changes in one shift or depot')
    expect(actionText({ type: 'enroll_driver', text: 'Book Ravi Kumar into First Aid, Tue 13 Jan, 14:00' }))
      .toBe('Book Ravi Kumar into First Aid, Tue 13 Jan, 14:00')
    expect(actionText({ type: 'move_driver', driver: { name: 'Sara Ali', employee_code: 'D012', shift: 'day' }, from: 'A', to: 'B' }))
      .toBe('Move Sara Ali (D012) from A to B')
  })
})

describe('approval result helpers', () => {
  it('links the calendar to the new and changed sessions, once each, in order', () => {
    expect(calendarLink({ new_session_ids: [12, 10], changed_session_ids: [10, 3] })).toBe('/schedule?sessions=3,10,12')
    expect(calendarLink({})).toBeNull()
  })

  it('explains a chance that stays near zero', () => {
    expect(chanceNote({ p_hit_before: 0, p_hit_after: 0.01, expected_gain: 24 })).toContain('closes part of the gap')
    expect(chanceNote({ p_hit_before: 0.99, p_hit_after: 0.99, expected_gain: 3 })).toContain('safety margin')
    expect(chanceNote({ p_hit_before: 0.2, p_hit_after: 0.7, expected_gain: 10 })).toBeNull()
  })

  it('pluralises', () => {
    expect(plural(1, 'driver')).toBe('1 driver')
    expect(plural(0, 'session')).toBe('0 sessions')
  })
})
