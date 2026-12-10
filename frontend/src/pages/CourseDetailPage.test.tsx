// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../components/ui'
import { Providers, fakeFetch } from '../test/fakeApi'
import CourseDetailPage from './CourseDetailPage'

// ResizeObserver is used by the charts; jsdom has none.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

afterEach(cleanup)

const page = <T,>(items: T[]) => ({ items, total: items.length, limit: 100, offset: 0 })
const NOW = '2026-05-21T09:00:00'

const problem = (id: number, status: string, details: Record<string, unknown> = {}) => ({
  id, course_id: 2, course_code: 'FE', course_name: 'Fuel Efficiency', status, risk_level: 'high', shortfall_type: 'attendance_gap',
  stale: false, opened_at: '2026-05-10T09:00:00', updated_at: '2026-05-14T09:00:00', resolved_at: null, age_days: 11, has_message: true,
  details: { p_hit: 0.12, ...details },
})

const session = { id: 41, course_id: 2, course_name: 'Fuel Efficiency', trainer_id: 1, trainer_name: 'Omar Haddad', room_id: 1, room_name: 'Room A',
  depot_id: 1, depot_name: 'Al Quoz', start: '2026-05-26T09:00:00', end: '2026-05-26T13:00:00', capacity: 12, booked: 9, fill_rate: 0.75, status: 'scheduled', source: 'seed' }

const detail = (alert: unknown) => ({
  course_id: 2, code: 'FE', name: 'Fuel Efficiency', target: 140, attended: 47, completion: 0.34, pace: 0.4, gap: 93, projected: 125,
  low: 112, high: 139, p_hit: 0.12, risk_level: 'high', shortfall_type: 'attendance_gap', show_up: 0.61, fill: 0.9, fleet_show_up: 0.78,
  completed_sessions: 10, future_sessions: 8, booked_future: 50, free_future: 40, pool_size: 300, pool_left: 200,
  reasons: [{ code: 'low_show_up', value: 0.61, fleet: 0.78 }, { code: 'projected_short', projected: 125, target: 140 }],
  alert_id: 9, alert_status: 'plans_ready', now: NOW,
  series: [{ week_end: '2026-05-16', actual: 40, pace: 50 }, { week_end: '2026-05-23', actual: 47, pace: 55 }, { week_end: '2026-12-31', actual: null, pace: 140 }],
  snapshots: [], upcoming: [session], alert,
})

const HISTORY = page([
  problem(3, 'resolved', { approved: { plan_id: 30, tag: 'Fewest changes', at: '2026-03-02T09:00:00', p_hit_before: 0.1, p_hit_after: 0.6 } }),
  problem(5, 'resolved'),
  problem(6, 'approved', { approved: { plan_id: 60, tag: 'Highest chance of hitting target', at: '2026-04-20T09:00:00', p_hit_before: 0.05, p_hit_after: 0.92 } }),
])

function show(alert: unknown, history = HISTORY) {
  fakeFetch({ '/api/tracking/courses/2': detail(alert), '/api/alerts?course_id=2': history })
  return render(
    <Providers><ToastProvider>
      <MemoryRouter initialEntries={['/courses/2']}>
        <Routes><Route path="/courses/:id" element={<CourseDetailPage />} /></Routes>
      </MemoryRouter>
    </ToastProvider></Providers>,
  )
}

describe('Course page', () => {
  it('shows the header sentence, the why bullets and the schedule link', async () => {
    show(null)
    expect(await screen.findByRole('heading', { name: 'Fuel Efficiency', level: 1 })).toBeTruthy()
    expect(screen.getByText(/47 of 140 drivers have done this course this year, and it is likely to fall short/)).toBeTruthy()
    expect(screen.getByText('Drivers are missing sessions: 61% turn up, 78% usual')).toBeTruthy()
    expect(screen.getByRole('link', { name: /See all on the schedule/ }).getAttribute('href')).toBe('/schedule?course=2')
    expect(screen.getByRole('button', { name: /Omar Haddad/ })).toBeTruthy()
    expect(screen.getByText('Nothing needs action on this course.')).toBeTruthy()
  })

  it('links the current problem card to the problem page with its next step', async () => {
    show(problem(9, 'plans_ready'))
    const card = await screen.findByTestId('problem-card')
    expect(within(card).getByText('Fuel Efficiency is behind: drivers are missing sessions.')).toBeTruthy()
    const link = within(card).getByRole('link', { name: /Choose an option/ })
    expect(link.getAttribute('href')).toBe('/action-needed/9')
    expect(within(card).getByText('12%')).toBeTruthy()
  })

  it('lists the options used for this course, newest first, with the chance before and after', async () => {
    show(null)
    const list = await screen.findByTestId('options-used')
    const rows = within(list).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]).getByText('Best chance')).toBeTruthy()
    expect(within(rows[0]).getByLabelText('Chance went from 5% to 92%')).toBeTruthy()
    expect(within(rows[0]).getByRole('link').getAttribute('href')).toBe('/action-needed/6')
    expect(within(rows[1]).getByText('Fewest changes')).toBeTruthy()
    expect(within(rows[1]).getByRole('link').getAttribute('href')).toBe('/action-needed/3')
  })

  it('says so when no option has been used yet', async () => {
    show(null, page([problem(5, 'open')]))
    expect(await screen.findByText('No option has been used for this course yet.')).toBeTruthy()
  })
})
