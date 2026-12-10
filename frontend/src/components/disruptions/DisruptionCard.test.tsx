// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../ui'
import type { Disruption, DisruptionEventView } from '../../lib/disruptions'
import { Providers, fakeFetch } from '../../test/fakeApi'
import { DisruptionCard } from './DisruptionCard'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const ev = (over: Partial<DisruptionEventView>): DisruptionEventView => ({
  index: 0, event_type: 'trainer_absent', status: 'resolved', match: null, entity: null, start_date: '2026-05-26', end_date: '2026-05-26',
  sessions: [], session_candidates: [], n_sessions: 2, n_bookings: 21, summary: '', effect: '', message: null, warnings: [], ...over,
})
const report = (events: DisruptionEventView[], over: Partial<Disruption> = {}): Disruption => ({
  id: 4, source: 'typed', manual: false, raw_text: 'Trainer Ahmed is off sick next Tuesday', event_type: 'trainer_absent', status: 'needs_confirmation',
  created_at: null, sim_time: '2026-05-21T09:00:00', events, parse: { provider: 'groq', tokens: 1887 }, error: null, applied: null, alerts: [], ...over,
})
const session = (key: number) => ({ key, label: `First Aid, Mon 25 May, 09:00`, course: 'First Aid', trainer: 'Priya Menon', room: 'Room 2, Al Quoz', start: '2026-05-25T09:00:00', booked: 14, within_lead_time: false })

function show(d: Disruption) {
  fakeFetch({ '/api/alerts': { items: [{ id: 9, course_name: 'First Aid', status: 'open' }], total: 1, limit: 100, offset: 0 } })
  render(<Providers><ToastProvider><MemoryRouter><DisruptionCard d={d} onChange={() => {}} /></MemoryRouter></ToastProvider></Providers>)
}

describe('DisruptionCard', () => {
  it('shows a clear match as found, with no picker, and can be confirmed', () => {
    show(report([ev({ status: 'needs_confirmation', match: { status: 'needs_confirmation', query: 'Ahmed', chosen: null,
      candidates: [{ key: 3, label: 'Ahmed Saleh', score: 100 }, { key: 5, label: 'Ahmed Fathy', score: 60 }] } })]))
    expect(screen.getByTestId('found')).toBeTruthy()
    expect(screen.queryByText('Who did you mean?')).toBeNull()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(screen.getByText('Ahmed Saleh')).toBeTruthy()
    expect(screen.getByText('2 sessions, 21 bookings')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Confirm and apply' }) as HTMLButtonElement).disabled).toBe(false)
    expect(document.body.textContent).not.toMatch(/groq|tokens/)
  })

  it('asks with radio cards and keeps confirm off, with a reason, until a session is picked', () => {
    show(report([ev({ event_type: 'session_cancelled', status: 'needs_confirmation', session_candidates: [session(1), session(2)] })]))
    const confirm = screen.getByRole('button', { name: 'Confirm and apply' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    expect(screen.getByTestId('confirm-reason').textContent).toBe('Pick a session first.')
    const radios = within(screen.getByRole('group', { name: 'Which session?' })).getAllByRole('radio')
    expect(screen.getAllByText('Room 2, Al Quoz, with Priya Menon, 14 booked')).toHaveLength(2)
    fireEvent.click(radios[1])
    expect(confirm.disabled).toBe(false)
    expect(screen.getByTestId('confirm-reason').textContent).toBe('Nothing changes until you confirm.')
  })

  it('shows "nothing found" as a friendly note with a link to that day', () => {
    show(report([ev({ event_type: 'session_cancelled', status: 'unresolved', message: 'No scheduled First Aid session found on Mon 25 May.', n_sessions: 0 })]))
    const note = screen.getByTestId('nothing-found')
    expect(note.textContent).toContain('No scheduled First Aid session found')
    expect(within(note).getByRole('link', { name: 'See that day on the schedule' }).getAttribute('href')).toBe('/schedule?from=2026-05-26')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says what was done, with links to the schedule and the problem', async () => {
    show(report([ev({ sessions: [session(11), session(12)] })], {
      status: 'applied', applied: { cancelled_sessions: 2, cancelled_bookings: 21, absences: 0, blocks: 1 },
      alerts: [{ course: 'First Aid', change: 'updated', alert_status: 'open', risk_level: 'high' }],
    }))
    expect(screen.getByText('Done. 2 sessions cancelled, 21 bookings cancelled. The expected totals have been updated.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'See it on the schedule' }).getAttribute('href')).toBe('/schedule?sessions=11,12')
    expect((await screen.findByRole('link', { name: 'Open the problem' })).getAttribute('href')).toBe('/action-needed/9')
  })
})

describe('Discard', () => {
  /** Holds the report like the page does, with a server that answers the discard when told to. */
  function withServer(answer: () => Promise<Response>) {
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/reject')) return answer()
      if (url.includes('/api/alerts')) return json({ items: [], total: 0, limit: 100, offset: 0 })
      return json({ items: [], total: 0, limit: 20, offset: 0 })
    }))
    function Holder() {
      const [d, setD] = useState(report([ev({ status: 'resolved' })], { status: 'parsed' }))
      return <DisruptionCard d={d} onChange={setD} />
    }
    render(<Providers><ToastProvider><MemoryRouter><Holder /></MemoryRouter></ToastProvider></Providers>)
  }

  it('shows the report as discarded before the server answers', async () => {
    let release: (r: Response) => void = () => {}
    withServer(() => new Promise((res) => { release = res }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(await screen.findByText('Discarded')).toBeTruthy()
    release(new Response(JSON.stringify(report([ev({ status: 'resolved' })], { status: 'rejected' })), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    expect(await screen.findByText(/Report discarded/)).toBeTruthy()
  })

  it('puts it back, with a plain message, if the server refuses', async () => {
    withServer(async () => new Response(JSON.stringify({ detail: 'This report was already applied.', code: 'not_pending' }), { status: 409, headers: { 'Content-Type': 'application/json' } }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(await screen.findByText('Could not discard the report')).toBeTruthy()
    expect(screen.queryByText('Discarded')).toBeNull()
    expect(screen.getByRole('button', { name: 'Confirm and apply' })).toBeTruthy()
  })
})
