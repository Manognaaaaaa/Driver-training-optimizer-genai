// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../components/ui'
import { Providers, fakeFetch } from '../test/fakeApi'
import SimulationPage from './SimulationPage'

afterEach(cleanup)

function show(outbox: unknown) {
  fakeFetch({
    '/api/sim/state': { now: '2026-05-19T00:00:00', seed: 42, year: 2026, day_of_year: 139 },
    '/api/sim/progress': [],
    '/api/calendar/outbox': outbox,
  })
  return render(<Providers><ToastProvider><MemoryRouter><SimulationPage /></MemoryRouter></ToastProvider></Providers>)
}

const DRY = { mode: 'dry_run', reason: 'CALENDAR_SYNC_ENABLED is false', counts: { pending: 0, done: 3, failed: 0 }, items: [] }

describe('Demo controls', () => {
  it('shows the date, the year strip, Play and the speed chips', async () => {
    show(DRY)
    expect(await screen.findByTestId('sim-page-date')).toHaveProperty('textContent', 'Tue 19 May 2026')
    expect(screen.getByText(/This app runs on a demo year/)).toBeTruthy()
    const strip = screen.getByTestId('year-strip')
    expect(within(strip).getByText('Day 139 of 365')).toBeTruthy()
    expect(within(strip).getByText('Dec')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
    const speeds = screen.getByRole('group', { name: 'Speed' })
    expect(within(speeds).getByRole('button', { name: /Normal/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(speeds).getByRole('button', { name: /Fast/ }))
    expect(within(speeds).getByRole('button', { name: /Fast/ }).getAttribute('aria-pressed')).toBe('true')
    for (const name of ['Next day', 'Next week', 'Jump 4 weeks', 'Start over…']) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('asks before starting over', async () => {
    show(DRY)
    fireEvent.click(await screen.findByRole('button', { name: 'Start over…' }))
    expect(screen.getByText(/Go back to 1 January with fresh data/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Yes, start over' })).toBeTruthy()
  })

  it('shows the calendar in practice mode, with the reason', async () => {
    show(DRY)
    const status = await screen.findByTestId('sync-status')
    expect(status.textContent).toBe('Practice mode, nothing is sent')
    expect(screen.getByText(/switched off in the settings/)).toBeTruthy()
  })

  it('shows a broken calendar in red with the reason', async () => {
    show({ ...DRY, mode: 'live', counts: { pending: 0, done: 0, failed: 1 }, items: [{
      id: 1, action: 'create', status: 'failed', attempts: 3, error: 'Calendar not found', note: null, created_at: '', processed_at: null,
      course: 'First Aid', session_start: '2026-05-24T09:00:00', session_status: 'scheduled', on_calendar: false, event: null,
    }] })
    const status = await screen.findByTestId('sync-status')
    expect(status.textContent).toBe('Not working')
    expect(status.getAttribute('data-tone')).toBe('broken')
    expect(screen.getByText('Reason: Calendar not found')).toBeTruthy()
  })
})
