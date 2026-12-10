import { describe, expect, it } from 'vitest'
import {
  firstName, formatInterval, formatPoints, formatRate, intervalVerdict, OUTCOME_LABELS, reminderResult, type GroupStats, type ReminderSummary,
} from './reminders'

describe('reminder formatting', () => {
  it('formats rates and signed points', () => {
    expect(formatRate(0.7243)).toBe('72.4%')
    expect(formatRate(null)).toBe('-')
    expect(formatPoints(0.081)).toBe('+8.1 points')
    expect(formatPoints(-0.02)).toBe('−2.0 points')
    expect(formatPoints(0)).toBe('0.0 points')
  })

  it('formats the 95% interval', () => {
    expect(formatInterval({ difference: 0.081, low: -0.02, high: 0.182, se: 0.05 }))
      .toBe('+8.1 points (95% range −2.0 to +18.2 points)')
  })

  it('explains the interval in plain words', () => {
    expect(intervalVerdict(null, 0.08)).toMatch(/Not enough/)
    expect(intervalVerdict({ difference: 0.09, low: 0.03, high: 0.15, se: 0.03 }, 0.08)).toMatch(/above zero.*inside/)
    expect(intervalVerdict({ difference: 0.04, low: -0.02, high: 0.1, se: 0.03 }, 0.08)).toMatch(/includes zero/)
    expect(intervalVerdict({ difference: 0.2, low: 0.12, high: 0.28, se: 0.04 }, 0.08)).toMatch(/outside/)
  })

  it('labels outcomes for a trainer', () => {
    expect(OUTCOME_LABELS.attended).toBe('Came')
    expect(OUTCOME_LABELS.no_show).toBe('Missed')
    expect(OUTCOME_LABELS.upcoming).toBe('Upcoming')
  })
})

describe('reminderResult', () => {
  const stats = (count: number, finished: number, rate: number | null): GroupStats =>
    ({ count, attended: 0, no_show: 0, upcoming: count - finished, cancelled: 0, finished, show_up_rate: rate })
  const summary = (t: GroupStats, c: GroupStats, d: ReminderSummary['difference']): ReminderSummary => ({
    groups: { treatment: t, control: c }, difference: d, configured_effect: 0.08, threshold: 0.7,
    messages: { llm: 0, template: 0 }, weeks: [],
  })

  it('says how much more often reminded drivers turned up', () => {
    expect(reminderResult(summary(stats(120, 100, 0.66), stats(120, 100, 0.61), { difference: 0.05, low: 0.01, high: 0.09, se: 0.02 })))
      .toBe('Drivers who got a reminder turned up 66% of the time, against 61% without (about 5 points more).')
  })

  it('says "fewer" when reminded drivers clearly came less', () => {
    expect(reminderResult(summary(stats(80, 60, 0.5), stats(80, 60, 0.62), { difference: -0.12, low: -0.2, high: -0.04, se: 0.04 })))
      .toMatch(/about 12 points fewer\)\.$/)
  })

  it('says when the gap is too small to be sure', () => {
    expect(reminderResult(summary(stats(40, 30, 0.64), stats(40, 30, 0.61), { difference: 0.03, low: -0.05, high: 0.11, se: 0.04 })))
      .toBe('Drivers who got a reminder turned up 64% of the time, against 61% without. The gap is too small to say yet whether reminders help.')
  })

  it('handles no data yet and too few finished', () => {
    expect(reminderResult(summary(stats(0, 0, null), stats(0, 0, null), null))).toMatch(/^No reminders have been sent yet/)
    expect(reminderResult(summary(stats(12, 4, 0.75), stats(12, 3, 0.66), null)))
      .toBe('Too few sessions have finished to compare yet: 4 with a reminder and 3 without. Check back in a few weeks.')
    expect(reminderResult(summary(stats(30, 20, 0.7), stats(30, 5, 0.6), { difference: 0.1, low: 0.01, high: 0.2, se: 0.05 })))
      .toMatch(/^Too few/)
  })

  it('takes the first name', () => {
    expect(firstName('Aisha  Khan')).toBe('Aisha')
    expect(firstName('Omar')).toBe('Omar')
  })
})
