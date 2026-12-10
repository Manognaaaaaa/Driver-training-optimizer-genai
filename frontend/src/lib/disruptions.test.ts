import { describe, expect, it } from 'vitest'
import { affectedSessionIds, appliedText, buildChoices, canConfirm, clearMatch, confirmBlocker, disruptionSummary, eventFacts,
  matchPercent, nothingFound, pendingReason, sourceLabel,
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
  it('says plainly when nothing needed to change', () => {
    expect(appliedText({ ...d, applied: { cancelled_sessions: 0, cancelled_bookings: 0, absences: 0, blocks: 1 } })).toBe('Done. No sessions needed to change.')
    expect(eventFacts(ev({ n_sessions: 0 }), (x) => x).at(-1)?.value).toBe('No sessions affected')
  })
  it('says what was applied', () => {
    expect(appliedText(d)).toBe('Done. 4 sessions cancelled, 37 bookings cancelled. The expected totals have been updated.')
  })
  it('names the source and the match', () => {
    expect(sourceLabel({ source: 'typed', manual: true })).toBe('Manual form')
    expect(sourceLabel({ source: 'simulator', manual: false })).toBe('Demo clock')
    expect(matchPercent(89.6)).toBe('90% match')
  })
})

describe('clear matches', () => {
  const match = (scores: number[]) => ({ status: 'needs_confirmation', query: 'Ahmed', chosen: null,
    candidates: scores.map((score, i) => ({ key: i + 1, label: `Person ${i + 1}`, score })) })
  it('needs one strong candidate well ahead of the rest', () => {
    expect(clearMatch(ev({ status: 'needs_confirmation', match: match([100]) }))?.key).toBe(1)
    expect(clearMatch(ev({ status: 'needs_confirmation', match: match([92, 70]) }))?.key).toBe(1)
    expect(clearMatch(ev({ status: 'needs_confirmation', match: match([92, 88]) }))).toBeNull()
    expect(clearMatch(ev({ status: 'needs_confirmation', match: match([85]) }))).toBeNull()
  })
  it('counts as settled and is sent with the choices', () => {
    const e = ev({ index: 0, status: 'needs_confirmation', match: match([100, 60]) })
    expect(pendingReason(e, undefined)).toBeNull()
    expect(canConfirm([e], {})).toBe(true)
    expect(buildChoices({}, [e])).toEqual([{ index: 0, key: 1 }])
    expect(buildChoices({ 0: { key: 2 } }, [e])).toEqual([{ index: 0, key: 2 }])
  })
})

describe('an item with nothing scheduled', () => {
  const e = ev({ index: 0, event_type: 'session_cancelled', status: 'unresolved', session_candidates: [],
    match: { status: 'resolved', query: 'First Aid', chosen: { key: 2, label: 'First Aid' }, candidates: [{ key: 2, label: 'First Aid', score: 100 }] } })
  it('is not found, not settled, and says why it cannot be applied', () => {
    expect(nothingFound(e)).toBe(true)
    expect(clearMatch(e)).toBeNull()
    expect(canConfirm([e], {})).toBe(false)
    expect(confirmBlocker([e], {})).toBe('Nothing on the schedule matches, so there is nothing to apply.')
  })
})

describe('confirmBlocker', () => {
  const s = { key: 1, label: 'First Aid, Mon 9 Mar, 09:00', course: 'First Aid', trainer: 'A', room: 'R', start: '', booked: 3, within_lead_time: false }
  it('names the item still waiting', () => {
    const events = [ev({ index: 0 }), ev({ index: 1, event_type: 'session_cancelled', status: 'needs_confirmation', session_candidates: [s] })]
    expect(confirmBlocker(events, {})).toBe('Pick a session for item 2 first.')
    expect(confirmBlocker(events, { 1: { session_keys: [1] } })).toBeNull()
    expect(confirmBlocker([ev({ index: 0, status: 'needs_confirmation', match: candidates })], {})).toBe('Pick the right match first.')
    expect(confirmBlocker([ev({ index: 0 })], { 0: { skip: true } })).toMatch(/nothing to apply/)
  })
})

describe('facts and ids', () => {
  it('lists who, when and the effect', () => {
    const e = ev({ entity: { key: 3, label: 'Ahmed Saleh' }, n_sessions: 4, n_bookings: 37 })
    expect(eventFacts(e, (d) => d.slice(5))).toEqual([
      { label: 'Trainer', value: 'Ahmed Saleh', kind: 'who' },
      { label: 'Off', value: '03-08 to 03-11', kind: 'when' },
      { label: 'Affects', value: '4 sessions, 37 bookings', kind: 'effect' },
    ])
  })
  it('collects the sessions a report touched and spots when nothing matched', () => {
    const s = (key: number) => ({ key, label: '', course: '', trainer: '', room: '', start: '', booked: 0, within_lead_time: false })
    expect(affectedSessionIds({ events: [ev({ sessions: [s(5), s(2)] }), ev({ sessions: [s(5)] })] })).toEqual([2, 5])
    expect(nothingFound(ev({ status: 'unresolved', match: null }))).toBe(true)
    expect(nothingFound(ev({ status: 'unresolved', match: candidates }))).toBe(false)
  })
})
