import { describe, expect, it } from 'vitest'
import { shortDate, todayWeek, withForecast } from './chart'

const series = [
  { week_end: '2026-01-03', actual: 0, pace: 1 },
  { week_end: '2026-01-10', actual: 5, pace: 3 },
  { week_end: '2026-06-27', actual: null, pace: 50 },
  { week_end: '2026-12-31', actual: null, pace: 100 },
]

describe('withForecast', () => {
  it('leaves the series alone without a forecast', () => {
    expect(withForecast(series).every((p) => p.band === null && p.forecast === null)).toBe(true)
  })

  it('fans the band out from the current count to the year-end range', () => {
    const rows = withForecast(series, { attended: 6, projected: 80, low: 70, high: 90, now: '2026-01-11T00:00:00' })
    expect(rows[0].band).toBeNull()
    expect(rows[1].band).toEqual([6, 6]) // anchor week sits before now, so it starts at today's count
    expect(rows[3].band).toEqual([70, 90])
    expect(rows[3].forecast).toBe(80)
    const mid = rows[2].band!
    expect(mid[0]).toBeGreaterThan(6)
    expect(mid[1]).toBeLessThan(90)
  })
})

describe('shortDate', () => {
  it('formats chart dates', () => {
    expect(shortDate('2026-01-11')).toBe('11 Jan')
    expect(shortDate('2026-12-31T00:00:00')).toBe('31 Dec')
  })
})

describe('todayWeek', () => {
  const s = [{ week_end: '2026-05-16' }, { week_end: '2026-05-23' }, { week_end: '2026-05-30' }]
  it('is the first week ending on or after the demo date', () => {
    expect(todayWeek(s, '2026-05-21T09:00:00')).toBe('2026-05-23')
    expect(todayWeek(s, '2026-05-16T09:00:00')).toBe('2026-05-16')
    expect(todayWeek(s, '2026-12-31T09:00:00')).toBe('2026-05-30')
    expect(todayWeek([], '2026-05-21')).toBeNull()
  })
})
