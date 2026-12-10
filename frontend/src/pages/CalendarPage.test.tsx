// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../components/ui'
import { Providers, fakeFetch } from '../test/fakeApi'
import CalendarPage from './CalendarPage'

// FullCalendar measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

afterEach(cleanup)

const page = <T,>(items: T[]) => ({ items, total: items.length, limit: 200, offset: 0 })
const COURSES = [
  { id: 1, code: 'DD', name: 'Defensive Driving' },
  { id: 2, code: 'FA', name: 'First Aid' },
]
const DEPOTS = [{ id: 1, name: 'Al Quoz' }, { id: 2, name: 'Jebel Ali' }]
const session = (id: number, course_id: number, course_name: string, start: string, status = 'scheduled') => ({
  id, course_id, course_name, trainer_id: 1, trainer_name: 'Sara Khan', room_id: 1, room_name: 'Room A', depot_id: 1,
  depot_name: 'Al Quoz', start, end: start.replace(/T(\d\d)/, (_, h) => `T${String(Number(h) + 3).padStart(2, '0')}`),
  capacity: 16, booked: 14, fill_rate: 14 / 16, status, source: 'seed',
})
// The demo clock is Thu 26 Mar 2026, so "this week" runs Sun 22 Mar to Sat 28 Mar.
const WEEK = [
  session(11, 1, 'Defensive Driving', '2026-03-23T09:00:00'),
  session(12, 2, 'First Aid', '2026-03-24T14:00:00'),
  session(13, 1, 'Defensive Driving', '2026-03-25T18:00:00'),
]

/** Shows the current link's query, so a test can read what the chips wrote. */
function Where() {
  return <output data-testid="where">{useLocation().search}</output>
}
const where = () => screen.getByTestId('where').textContent ?? ''

function show(entry: string, routes: Record<string, unknown> = {}) {
  const fetch = fakeFetch({
    '/api/sim/state': { now: '2026-03-26T09:00:00', seeded: true },
    '/api/courses': page(COURSES),
    '/api/depots': DEPOTS,
    '/api/calendar': WEEK,
    ...routes,
  })
  render(<Providers><ToastProvider><MemoryRouter initialEntries={[entry]}><CalendarPage /><Where /></MemoryRouter></ToastProvider></Providers>)
  return fetch
}
const calendarCalls = (fetch: ReturnType<typeof fakeFetch>) =>
  fetch.mock.calls.map(([u]) => decodeURIComponent(String(u))).filter((u) => u.includes('/api/calendar'))
const chip = (group: string, name: string) => within(screen.getByRole('group', { name: group })).getByRole('button', { name })

describe('Schedule page', () => {
  it('shows only the sessions in the link with ?sessions=', async () => {
    show('/schedule?sessions=12,13', { '/api/sessions?ids=': page([WEEK[1], WEEK[2]]) })
    expect(await screen.findByText(/Showing only the 2 sessions changed by the option you chose/)).toBeTruthy()
    await screen.findByText('First Aid', { selector: '.fc-event *' })
    const titles = () => [...document.querySelectorAll('.fc-event')].map((e) => e.textContent)
    await waitFor(() => expect(titles()).toHaveLength(2))
    expect(titles().join(' ')).not.toContain('09:00')
    expect(titles()[0]).toContain('14/16')
  })

  it('sets the course chip from ?course= and asks only for that course', async () => {
    const fetch = show('/schedule?course=2')
    await screen.findByRole('group', { name: 'Course' })
    await waitFor(() => expect(chip('Course', 'First Aid').getAttribute('aria-pressed')).toBe('true'))
    expect(chip('Course', 'Defensive Driving').getAttribute('aria-pressed')).toBe('false')
    await waitFor(() => expect(calendarCalls(fetch).some((u) => u.includes('course_id=2'))).toBe(true))
  })

  it('puts a chosen chip in the link, and clears it on a second click', async () => {
    show('/schedule')
    await screen.findByRole('button', { name: 'Jebel Ali' })
    fireEvent.click(chip('Depot', 'Jebel Ali'))
    await waitFor(() => expect(where()).toContain('depot=2'))
    expect(chip('Depot', 'Jebel Ali').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(chip('Depot', 'Jebel Ali'))
    await waitFor(() => expect(where()).not.toContain('depot='))
  })

  it('points to the next session when the chosen course has none this week', async () => {
    const fetch = show('/schedule?course=2', {
      // The visible week (from Sun 22 Mar) has nothing for First Aid...
      '/api/calendar?start=2026-03-22': [],
      // ...and the 8 weeks after it (from Sun 29 Mar) have one cancelled and one going ahead.
      '/api/calendar?start=2026-03-29': [
        session(20, 2, 'First Aid', '2026-04-05T09:00:00', 'cancelled'),
        session(21, 2, 'First Aid', '2026-04-07T14:00:00'),
      ],
    })
    expect(await screen.findByText('No First Aid sessions this week.')).toBeTruthy()
    expect(screen.getByText('The next one is Tue 7 Apr, 14:00.')).toBeTruthy()
    expect(calendarCalls(fetch).some((u) => u.includes('start=2026-03-29T00:00:00&end=2026-05-24T00:00:00&course_id=2'))).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Go to that week' }))
    await waitFor(() => expect(where()).toContain('from=2026-04-07'))
  })

  it('shows a legend of course colours and cancelled', async () => {
    show('/schedule')
    const key = await screen.findByRole('list', { name: 'Colour key' })
    await waitFor(() => expect(within(key).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Defensive Driving', 'First Aid', 'Cancelled']))
  })

  it('opens a session with its seats, trainer and who is booked', async () => {
    const detail = { ...WEEK[1], roster: [
      { enrollment_id: 1, driver_id: 5, employee_code: 'D0005', driver_name: 'Omar Ali', shift: 'night', status: 'booked' },
    ] }
    show('/schedule', { '/api/sessions/12': detail })
    const event = await screen.findByText('First Aid', { selector: '.fc-event *' })
    fireEvent.click(event)
    const drawer = await screen.findByRole('dialog', { name: 'First Aid' })
    expect(await within(drawer).findByText('14 of 16')).toBeTruthy()
    expect(within(drawer).getByText('2 seats left', { exact: false })).toBeTruthy()
    expect(within(drawer).getByText('Sara Khan')).toBeTruthy()
    expect(within(drawer).getByText('Omar Ali')).toBeTruthy()
    expect(within(drawer).getByText('Night')).toBeTruthy()
    // Tue 24 Mar is before the demo date, so the booking can no longer be changed.
    expect(within(drawer).queryByRole('button', { name: 'Cancel booking' })).toBeNull()
  })
})
