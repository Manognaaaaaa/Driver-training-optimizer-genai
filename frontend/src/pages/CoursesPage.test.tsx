// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../components/ui'
import { Providers, fakeFetch } from '../test/fakeApi'
import CoursesPage from './CoursesPage'

// ResizeObserver is used by the charts; jsdom has none.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

afterEach(cleanup)

const course = (id: number, name: string, risk: string) => ({
  course_id: id, code: `C${id}`, name, target: 140, attended: 60, completion: 0.43, pace: 0.4, gap: 80, projected: 128,
  low: 118, high: 138, p_hit: 0.2, risk_level: risk, shortfall_type: null, show_up: 0.8, fill: 0.9, fleet_show_up: 0.8,
  completed_sessions: 10, future_sessions: 8, booked_future: 50, free_future: 40, pool_size: 300, pool_left: 200,
  reasons: [], alert_id: null, alert_status: null,
})

const COURSES = [course(2, 'Fuel Efficiency', 'low'), course(1, 'First Aid', 'high'), course(3, 'EV Handling', 'medium')]

function Where() {
  return <p data-testid="where">{useLocation().search}</p>
}

function show(url = '/courses') {
  fakeFetch({ '/api/tracking/courses': COURSES })
  return render(
    <Providers><ToastProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes><Route path="/courses" element={<><CoursesPage /><Where /></>} /></Routes>
      </MemoryRouter>
    </ToastProvider></Providers>,
  )
}

describe('Courses list', () => {
  it('shows a card per course, most urgent first, and keeps Update now', async () => {
    show()
    const grid = await screen.findByTestId('course-cards')
    const names = within(grid).getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(names).toEqual(['/courses/1', '/courses/3', '/courses/2'])
    expect(screen.getByRole('button', { name: 'Cards' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Update now' })).toBeTruthy()
  })

  it('switches to the table and back, keeping the view in the link', async () => {
    show()
    await screen.findByTestId('course-cards')
    fireEvent.click(screen.getByRole('button', { name: 'Table' }))
    expect(screen.getByTestId('where').textContent).toBe('?view=table')
    expect(screen.queryByTestId('course-cards')).toBeNull()
    expect(screen.getByRole('columnheader', { name: /Course/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }))
    expect(screen.getByTestId('where').textContent).toBe('')
    expect(screen.getByTestId('course-cards')).toBeTruthy()
  })

  it('opens on the table from ?view=table', async () => {
    show('/courses?view=table')
    expect(await screen.findByRole('columnheader', { name: /Course/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Table' }).getAttribute('aria-pressed')).toBe('true')
  })
})
