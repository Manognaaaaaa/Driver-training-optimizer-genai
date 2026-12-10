import { describe, expect, it } from 'vitest'
import { SPEEDS, syncState, yearProgress } from './demoYear'

describe('yearProgress', () => {
  it('puts 1 January at the start', () => {
    const p = yearProgress('2026-01-01T00:00:00')
    expect(p).toMatchObject({ year: 2026, dayOfYear: 1, daysInYear: 365, daysLeft: 364 })
    expect(p.fraction).toBeCloseTo(1 / 365)
    expect(p.months[0]).toMatchObject({ label: 'Jan', start: 0, state: 'current' })
    expect(p.months.slice(1).every((m) => m.state === 'future')).toBe(true)
  })

  it('marks past, current and future months mid-year', () => {
    const p = yearProgress('2026-05-19T09:00:00')
    expect(p.dayOfYear).toBe(139)
    expect(p.months.map((m) => m.state).join(',')).toBe('past,past,past,past,current,future,future,future,future,future,future,future')
    expect(p.months[4].start).toBeCloseTo(120 / 365)
    expect(p.fraction).toBeGreaterThan(p.months[4].start)
    expect(p.fraction).toBeLessThan(p.months[5].start)
  })

  it('has twelve months that fill the year exactly', () => {
    const p = yearProgress('2028-02-29')
    expect(p.daysInYear).toBe(366)
    expect(p.months).toHaveLength(12)
    expect(p.months.reduce((s, m) => s + m.width, 0)).toBeCloseTo(1)
    expect(p.months[11].start + p.months[11].width).toBeCloseTo(1)
  })

  it('ends at 1 on 31 December', () => {
    const p = yearProgress('2026-12-31T00:00:00')
    expect(p.fraction).toBe(1)
    expect(p.daysLeft).toBe(0)
    expect(p.months[11].state).toBe('current')
  })
})

describe('speeds', () => {
  it('offers Slow, Normal and Fast', () => {
    expect(SPEEDS.map((s) => `${s.label} ${s.seconds}`)).toEqual(['Slow 5', 'Normal 3', 'Fast 1'])
  })
})

describe('syncState', () => {
  const base = { reason: null, counts: { pending: 0, done: 2, failed: 0 }, items: [] }
  it('is connected when live with no failures', () => {
    expect(syncState({ ...base, mode: 'live' })).toEqual({ tone: 'ok', label: 'Connected', reason: null })
  })
  it('is practice mode on a dry run, with the reason in plain words', () => {
    const s = syncState({ ...base, mode: 'dry_run', reason: 'CALENDAR_SYNC_ENABLED is false' })
    expect(s).toEqual({ tone: 'practice', label: 'Practice mode, nothing is sent', reason: 'sending to Google Calendar is switched off in the settings' })
  })
  it('is not working when live sends fail, with the error', () => {
    const failed = { id: 1, action: 'create', status: 'failed', attempts: 3, error: 'Google said no', note: null } as const
    const s = syncState({ ...base, mode: 'live', counts: { pending: 0, done: 0, failed: 1 }, items: [failed as never] })
    expect(s).toEqual({ tone: 'broken', label: 'Not working', reason: 'Google said no' })
    expect(syncState({ ...base, mode: 'live', counts: { pending: 0, done: 0, failed: 2 } }).reason).toBe('2 changes could not be sent.')
  })
})
