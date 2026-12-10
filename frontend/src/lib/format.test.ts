import { describe, expect, it } from 'vitest'
import { formatDate, formatDateRange, formatDateTime, formatPercent, formatSimDate, formatTime, formatWhen, toApiDateTime } from './format'

describe('date formatting', () => {
  it('formats session times like "Sun 11 Jan, 09:00"', () => {
    expect(formatDateTime('2026-01-11T09:00:00')).toBe('Sun 11 Jan, 09:00')
    expect(formatDateTime('2026-12-31T18:00:00')).toBe('Thu 31 Dec, 18:00')
  })

  it('formats the sim date with the year', () => {
    expect(formatSimDate('2026-01-01T00:00:00')).toBe('Thu 1 Jan 2026')
  })

  it('formats plain dates, times and ranges', () => {
    expect(formatDate('2026-03-01')).toBe('Sun 1 Mar')
    expect(formatTime('2026-03-01T14:00:00')).toBe('14:00')
    expect(formatDateRange('2026-03-01', '2026-03-01')).toBe('Sun 1 Mar')
    expect(formatDateRange('2026-03-01', '2026-03-03')).toBe('Sun 1 Mar to Tue 3 Mar')
  })

  it('never shifts the date by time zone', () => {
    // Late evening and midnight must stay on the same calendar day.
    expect(formatDate('2026-01-11T23:59:00')).toBe('Sun 11 Jan')
    expect(formatDate('2026-01-11T00:00:00')).toBe('Sun 11 Jan')
  })

  it('builds API date-times and percentages', () => {
    expect(toApiDateTime('2026-01-11', 9)).toBe('2026-01-11T09:00:00')
    expect(formatPercent(0.666)).toBe('67%')
  })
})

describe('formatWhen', () => {
  it('drops a midnight time, which only means "no time of day"', () => {
    expect(formatWhen('2026-05-21T00:00:00')).toBe('Thu 21 May')
    expect(formatWhen('2026-01-11T09:00:00')).toBe('Sun 11 Jan, 09:00')
  })
})

describe('UI-7 formats', () => {
  it('shows percentages without decimals unless under 10%', async () => {
    const { formatPercent } = await import('./format')
    expect(formatPercent(0.66)).toBe('66%')
    expect(formatPercent(0.045)).toBe('4.5%')
    expect(formatPercent(0.05)).toBe('5%')
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(1)).toBe('100%')
  })
  it('adds thousands separators', async () => {
    const { formatNumber } = await import('./format')
    expect(formatNumber(12345)).toBe('12,345')
  })
  it('gives recent days relative to the demo clock', async () => {
    const { formatRelative } = await import('./format')
    const now = '2026-05-21T09:00:00'
    expect(formatRelative('2026-05-21T00:00:00', now)).toBe('today')
    expect(formatRelative('2026-05-20T15:00:00', now)).toBe('yesterday')
    expect(formatRelative('2026-05-18', now)).toBe('3 days ago')
    expect(formatRelative('2026-05-23', now)).toBe('in 2 days')
    expect(formatRelative('2026-05-01', now)).toBe('Fri 1 May')
  })
})
