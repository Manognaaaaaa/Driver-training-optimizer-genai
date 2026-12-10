import { describe, expect, it } from 'vitest'
import { appliedText, buildChoices, canConfirm, disruptionSummary, matchPercent, pendingReason, sourceLabel,
  type Disruption, type DisruptionEventView } from './disruptions'

function ev(over: Partial<DisruptionEventView>): DisruptionEventView {
  return {
    index: 0, event_type: 'trainer_absent', status: 'resolved', match: null, entity: null, start_date: '2026-03-08',
    end_date: '2026-03-11', sessions: [], session_candidates: [], n_sessions: 0, n_bookings: 0,
    summary: 'Trainer: Ahmed Saleh, off Sun 8 Mar to Wed 11 Mar, 4 sessions affected, 37 bookings', effect: '',
    message: null, warnings: [], ...over,
  }
}

const candidates = { status: 'needs_confirmation', query: 'Ahmed', chosen: null,
  candidates: [{ key: 7, label: 'Ahmed Fathy (D0269)', score: 95 }, { key: 9, label: 'Ahmed Hassan (D0143)', score: 95 }] }

describe('pendingReason', () => {
  it('is null for a resolved or skipped event', () => {
    expect(pendingReason(ev({}), undefined)).toBeNull()
    expect(pendingReason(ev({ status: 'unresolved' }), { skip: true })).toBeNull()
  })
  it('asks for a pick until one is made', () => {
    const e = ev({ status: 'needs_confirmation', match: candidates })
    expect(pendingReason(e, undefined)).toBe('Pick the right match.')
    expect(pendingReason(e, { key: 7 })).toBeNull()
  })
  it('asks for a session when several match', () => {
    const s = { key: 1, label: 'First Aid, Mon 9 Mar, 09:00', course: 'First Aid', trainer: 'A', room: 'R', start: '', booked: 3, within_lead_time: false }
    const e = ev({ event_type: 'session_cancelled', status: 'needs_confirmation', session_candidates: [s] })
    expect(pendingReason(e, undefined)).toBe('Pick the session to cancel.')
    expect(pendingReason(e, { session_keys: [1] })).toBeNull()
  })
  it('only allows skipping when nothing matches', () => {
    expect(pendingReason(ev({ status: 'unresolved', match: { ...candidates, candidates: [] } }), undefined)).toMatch(/Skip/)
  })
})

describe('canConfirm and buildChoices', () => {
  const events = [ev({ index: 0 }), ev({ index: 1, status: 'needs_confirmation', match: candidates })]
  it('needs every event settled and at least one applied', () => {
    expect(canConfirm(events, {})).toBe(false)
    expect(canConfirm(events, { 1: { key: 9 } })).toBe(true)
    expect(canConfirm(events, { 0: { skip: true }, 1: { skip: true } })).toBe(false)
  })
  it('sends only real picks, in order', () => {
    expect(buildChoices({ 1: { key: 9 }, 0: {} })).toEqual([{ index: 1, key: 9 }])
  })
})

describe('labels', () => {
  const d = {
    id: 1, source: 'typed', manual: false, raw_text: 'Ahmed off', event_type: 'trainer_absent', status: 'applied',
    created_at: null, sim_time: null, events: [ev({})], parse: null, error: null,
    applied: { cancelled_sessions: 4, cancelled_bookings: 37, absences: 0, blocks: 1 },
    alerts: [{ course: 'First Aid', change: 'updated', alert_status: 'open', risk_level: 'high' }],
  } as Disruption
  it('summarises the events', () => {
    expect(disruptionSummary(d)).toBe('Trainer: Ahmed Saleh, off Sun 8 Mar to Wed 11 Mar, 4 sessions affected, 37 bookings')
    expect(disruptionSummary({ events: [], raw_text: null, error: 'Not read' })).toBe('Not read')
  })
  it('says what was applied', () => {
    expect(appliedText(d)).toBe('Applied: 4 sessions cancelled, 37 bookings cancelled, alerts updated.')
  })
  it('names the source and the match', () => {
    expect(sourceLabel({ source: 'typed', manual: true })).toBe('Manual form')
    expect(sourceLabel({ source: 'simulator', manual: false })).toBe('Demo clock')
    expect(matchPercent(89.6)).toBe('90% match')
  })
})
