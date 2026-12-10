// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { Providers, fakeFetch } from '../test/fakeApi'
import AuditLogPage from './AuditLogPage'

afterEach(cleanup)

const row = (id: number, actor: string, action: string, sim_time: string, details: Record<string, unknown> = {}, entity_type: string | null = null) => ({
  id, actor, action, entity_type, entity_id: null, details, sim_time, created_at: '2026-12-10T10:00:00',
})

const ROWS = [
  row(10, 'trainer', 'plan_approved', '2026-05-19T10:30:00', { bookings: 3 }),
  row(9, 'trainer', 'enrollment_created', '2026-05-19T10:30:00', {}, 'enrollment'),
  row(8, 'trainer', 'enrollment_created', '2026-05-19T10:30:00', {}, 'enrollment'),
  row(7, 'trainer', 'enrollment_created', '2026-05-19T10:30:00', {}, 'enrollment'),
  row(6, 'system', 'reminders_sent', '2026-05-18T00:00:00', { treatment: 4 }),
  row(5, 'simulator', 'advance', '2026-05-11T00:00:00', { days: 7 }),
]

function Where() {
  return <p data-testid="where">{useLocation().search}</p>
}

function show(url = '/activity') {
  fakeFetch({
    '/api/sim/state': { now: '2026-05-19T09:00:00', seed: 42, year: 2026, day_of_year: 139 },
    '/api/alerts': { items: [], total: 0, limit: 50, offset: 0 },
    '/api/audit/facets': { actors: ['simulator', 'system', 'trainer'], actions: ['advance'], entity_types: ['enrollment'] },
    '/api/audit': { items: ROWS, total: ROWS.length, limit: 200, offset: 0 },
  })
  return render(
    <Providers>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="/activity" element={<><AuditLogPage /><Where /></>} /></Routes>
      </MemoryRouter>
    </Providers>,
  )
}

describe('Activity history', () => {
  it('shows a timeline by default, grouped by demo day, with who did it', async () => {
    show()
    const timeline = await screen.findByTestId('activity-timeline')
    expect(screen.getByRole('button', { name: 'Timeline' }).getAttribute('aria-pressed')).toBe('true')
    const today = within(timeline).getByRole('region', { name: 'Today' })
    expect(within(today).getByText('3 drivers booked.')).toBeTruthy()
    expect(within(today).getAllByText('You')).toHaveLength(2)
    const yesterday = within(timeline).getByRole('region', { name: 'Yesterday' })
    expect(within(yesterday).getByText('The AI')).toBeTruthy()
    expect(within(timeline).getByRole('region', { name: 'Mon 11 May' })).toBeTruthy()
  })

  it('filters by who with a chip', async () => {
    show()
    await screen.findByTestId('activity-timeline')
    fireEvent.click(within(screen.getByRole('group', { name: 'Who' })).getByRole('button', { name: 'The AI' }))
    expect(screen.getByTestId('where').textContent).toBe('?who=ai')
    const timeline = await screen.findByTestId('activity-timeline')
    expect(within(timeline).getAllByRole('listitem')).toHaveLength(1)
    expect(within(timeline).getByText(/Reminders were sent to 4 drivers/)).toBeTruthy()
  })

  it('switches to the table, with a Demo date column and CSV export', async () => {
    show()
    await screen.findByTestId('activity-timeline')
    fireEvent.click(screen.getByRole('button', { name: 'Table view' }))
    expect(screen.getByTestId('where').textContent).toBe('?view=table')
    expect(await screen.findByRole('columnheader', { name: 'Demo date' })).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: /sim/i })).toBeNull()
    expect(screen.getByRole('link', { name: 'Export CSV' })).toBeTruthy()
    expect(screen.queryByTestId('activity-timeline')).toBeNull()
  })
})
