import { describe, expect, it } from 'vitest'
import { actionText, ageText, chanceChange, changes, fairnessText, gainText, tagLine } from './inbox'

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
