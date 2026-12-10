import { describe, expect, it } from 'vitest'
import { accentColor, addDays, firstDate, nextSessionHint, parseScheduleParams, parseSessionIds } from './calendarFilter'

describe('calendar session filter', () => {
  it('reads ids from the URL and drops bad parts', () => {
    expect(parseSessionIds('3,10, 12,x,-1,10')).toEqual([3, 10, 12])
    expect(parseSessionIds('')).toBeNull()
    expect(parseSessionIds('abc')).toBeNull()
    expect(parseSessionIds(null)).toBeNull()
  })

  it('opens on the earliest session', () => {
    expect(firstDate(['2026-06-04T14:00:00', '2026-05-25T09:00:00'])).toBe('2026-05-25')
    expect(firstDate([])).toBeNull()
  })
})

describe('parseScheduleParams', () => {
  const parse = (qs: string) => parseScheduleParams(new URLSearchParams(qs))

  it('is all off for an empty link', () => {
    expect(parse('')).toEqual({ courseId: null, depotId: null, from: null, sessionIds: null })
  })

  it('reads course, depot, week and sessions together', () => {
    expect(parse('?course=2&depot=3&from=2026-06-01&sessions=5,4')).toEqual({
      courseId: 2, depotId: 3, from: '2026-06-01', sessionIds: [5, 4],
    })
  })

  it('ignores malformed values', () => {
    expect(parse('course=abc&depot=-1&from=2026-02-30')).toEqual({ courseId: null, depotId: null, from: null, sessionIds: null })
    expect(parse('course=0&depot=1.5&from=1%20June')).toMatchObject({ courseId: null, depotId: null, from: null })
    expect(parse('course=%204%20&from=2026-12-31').courseId).toBe(4)
    expect(parse('from=2026-12-31').from).toBe('2026-12-31')
  })
})

describe('nextSessionHint', () => {
  const s = (start: string, status = 'scheduled') => ({ start, status })

  it('picks the earliest session at or after the given time', () => {
    const list = [s('2026-06-09T09:00:00'), s('2026-06-02T14:00:00'), s('2026-05-20T09:00:00')]
    expect(nextSessionHint(list, '2026-05-31T00:00:00')).toEqual(s('2026-06-02T14:00:00'))
    expect(nextSessionHint(list, '2026-06-02T14:00:00')).toEqual(s('2026-06-02T14:00:00'))
  })

  it('skips cancelled sessions', () => {
    const list = [s('2026-06-02T09:00:00', 'cancelled'), s('2026-06-04T18:00:00')]
    expect(nextSessionHint(list, '2026-06-01T00:00:00')?.start).toBe('2026-06-04T18:00:00')
  })

  it('returns null when nothing is left', () => {
    expect(nextSessionHint([], '2026-06-01T00:00:00')).toBeNull()
    expect(nextSessionHint([s('2026-05-01T09:00:00'), s('2026-06-03T09:00:00', 'cancelled')], '2026-06-01T00:00:00')).toBeNull()
  })
})

describe('helpers', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-03-29T00:00:00', 56)).toBe('2026-05-24T00:00:00')
    expect(addDays('2026-12-27T00:00:00', 7)).toBe('2027-01-03T00:00:00')
  })

  it('turns an accent class into a CSS colour', () => {
    expect(accentColor('bg-course-3')).toBe('var(--color-course-3)')
  })
})
