import { describe, expect, it } from 'vitest'
import { firstDate, parseSessionIds } from './calendarFilter'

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
