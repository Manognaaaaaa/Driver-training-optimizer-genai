// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEMO_BANNER_KEY } from '../lib/demo'
import { Providers, fakeFetch } from '../test/fakeApi'
import DashboardPage from './DashboardPage'

// ResizeObserver is used by the charts; jsdom has none.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

const page = <T,>(items: T[]) => ({ items, total: items.length, limit: 20, offset: 0 })
const NOW = '2026-05-21T09:00:00'

const course = (id: number, name: string, risk: string, extra: Record<string, unknown> = {}) => ({
  course_id: id, code: `C${id}`, name, target: 140, attended: 60, completion: 0.43, pace: 0.4, gap: 80, projected: 128,
  low: 118, high: 138, p_hit: 0.2, risk_level: risk, shortfall_type: null, show_up: 0.8, fill: 0.9, fleet_show_up: 0.8,
  completed_sessions: 10, future_sessions: 8, booked_future: 50, free_future: 40, pool_size: 300, pool_left: 200,
  reasons: [], alert_id: null, alert_status: null, ...extra,
})

const COURSES = [
  course(2, 'Fuel Efficiency', 'low'),
  course(1, 'First Aid', 'high', { shortfall_type: 'attendance_gap', reasons: [{ code: 'low_show_up', value: 0.6, fleet: 0.73 }] }),
]

const SUMMARY = {
  now: NOW, target: 280, attended: 120, completion: 0.43, expected: 0.38, courses: 2, at_risk: 1,
  by_risk: { high: 1, medium: 0, low: 1, achieved: 0, insufficient_data: 0 }, open_alerts: 2,
  series: [{ week_end: '2026-05-16', actual: 110, pace: 100 }, { week_end: '2026-05-23', actual: 120, pace: 108 }, { week_end: '2026-12-31', actual: null, pace: 280 }],
}

const firstAid = { id: 7, course_id: 1, course_name: 'First Aid', risk_level: 'high', status: 'plans_ready', details: { projected: 128, target: 140 } }

function api(waiting: boolean) {
  return {
    '/api/tracking/summary': SUMMARY,
    '/api/tracking/courses': COURSES,
    '/api/tracking/courses/': { ...COURSES[0], series: [] },
    '/api/alerts?status=plans_ready': page(waiting ? [firstAid] : []),
    '/api/alerts?status=open': page([]),
    '/api/alerts?status=no_valid_plans': page(waiting ? [{ id: 8, course_id: 3, course_name: 'EV Handling', risk_level: 'high', status: 'no_valid_plans', details: {} }] : []),
    '/api/alerts?limit=50': page(waiting ? [firstAid] : []),
    '/api/alerts/7/plans': { alert_id: 7, plans: [1, 2, 3].map((id) => ({ id, status: 'proposed' })) },
    '/api/disruptions?status=parsed': page(waiting ? [{ id: 3, raw_text: 'Trainer Ahmed is sick', status: 'parsed' }] : []),
    '/api/disruptions?status=needs_confirmation': page([]),
    '/api/audit?action=plan_approved': page(waiting ? [{ id: 40, actor: 'trainer', action: 'plan_approved', entity_type: 'plan', entity_id: 1, details: { alert_id: 7, sessions_created: 3, bookings: 41 }, sim_time: '2026-05-19T00:00:00', created_at: '' }] : []),
    '/api/audit?action=': page([]),
  }
}

function renderHome() {
  return render(
    <Providers>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </Providers>,
  )
}

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('Home', () => {
  it('greets, sums up and lists what needs you, most urgent first', async () => {
    fakeFetch(api(true))
    renderHome()
    expect(await screen.findByRole('heading', { name: 'Good morning' })).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('home-summary').textContent)
      .toBe('1 of 2 courses is behind. 1 needs your decision, 1 problem report needs a check and 1 has no workable option.'))

    const list = await screen.findByTestId('attention-list')
    await waitFor(() => expect(within(list).getAllByRole('listitem')[0].textContent).toContain('3 options ready'))
    const rows = within(list).getAllByRole('listitem')
    expect(rows.map((r) => within(r).getByRole('link').textContent)).toEqual(['Choose an option', 'Check report', 'Try again'])
    expect(rows[0].textContent).toContain('First Aid is behind. 3 options ready. Choose one.')
  })

  it('shows each course with one plain reason, most urgent first, and this week', async () => {
    fakeFetch(api(true))
    renderHome()
    await screen.findByText('Drivers are missing sessions: 60% turn up, 73% usual')
    const cards = screen.getAllByRole('link').filter((a) => /\/courses\/\d+$/.test(a.getAttribute('href') ?? ''))
    // The card's name is its visible text: course, status, progress and the reason.
    expect(cards[0].textContent).toMatch(/^First Aid.*Behind/)
    expect(cards[0].textContent).toContain('Drivers are missing sessions: 60% turn up, 73% usual')
    expect(cards[0].textContent).toContain('Expected by 31 Dec: 128 of 140')
    expect(await screen.findByText('You chose an option for First Aid: 3 sessions and 41 bookings added.')).toBeTruthy()
    expect(screen.getByText('2 days ago')).toBeTruthy()
    // the old blocks are gone
    expect(screen.queryByText('All courses')).toBeNull()
  })

  it('says all clear when nothing waits', async () => {
    fakeFetch(api(false))
    renderHome()
    expect(await screen.findByText('All clear. Nothing needs you right now.')).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('home-summary').textContent).toBe('1 of 2 courses is behind. Nothing needs you right now.'))
    expect(await screen.findByText('Nothing happened this week yet.')).toBeTruthy()
  })

  it('hides the demo steps when dismissed, and remembers it', async () => {
    fakeFetch(api(false))
    renderHome()
    const banner = await screen.findByRole('complementary', { name: 'Demo steps' })
    expect(within(banner).getAllByRole('listitem')).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'Hide the demo steps' }))
    expect(screen.queryByRole('complementary', { name: 'Demo steps' })).toBeNull()
    expect(localStorage.getItem(DEMO_BANNER_KEY)).toBe('hidden')
    cleanup()
    renderHome()
    await screen.findByRole('heading', { name: 'Good morning' })
    expect(screen.queryByRole('complementary', { name: 'Demo steps' })).toBeNull()
  })
})
