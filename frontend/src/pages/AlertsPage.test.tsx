// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { Providers, fakeFetch } from '../test/fakeApi'
import AlertsPage from './AlertsPage'

afterEach(cleanup)

const a = (id: number, course_name: string, status: string) => ({
  id, course_id: id, course_code: 'C', course_name, status, risk_level: 'high', shortfall_type: 'capacity_gap', stale: false,
  age_days: 14, updated_at: '', details: { projected: 120, target: 140, p_hit: 0.1 },
})
const ITEMS = [a(1, 'First Aid', 'approved'), a(2, 'Fuel Efficiency', 'plans_ready'), a(3, 'EV Handling', 'open'), a(4, 'Hazmat Awareness', 'planning')]

function show(entry = '/action-needed') {
  fakeFetch({ '/api/alerts': { items: ITEMS, total: ITEMS.length, limit: 100, offset: 0 } })
  render(<Providers><MemoryRouter initialEntries={[entry]}><AlertsPage /></MemoryRouter></Providers>)
}
const names = () => within(screen.getByTestId('problem-list')).getAllByRole('link').filter((l) => l.className.includes('font-semibold')).map((l) => l.textContent)

describe('Action needed', () => {
  it('shows what is waiting by default, options to choose first', async () => {
    show()
    await screen.findByTestId('problem-list')
    expect(names()).toEqual(['Fuel Efficiency', 'EV Handling'])
    expect(screen.getByRole('link', { name: 'Choose an option' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Find options' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Waiting for you/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('counts and filters with the chips', async () => {
    show()
    await screen.findByTestId('problem-list')
    expect(screen.getByRole('button', { name: /Waiting for you/ }).textContent).toContain('2')
    expect(screen.getByRole('button', { name: /All/ }).textContent).toContain('4')
    fireEvent.click(screen.getByRole('button', { name: /Done/ }))
    expect(names()).toEqual(['First Aid'])
    expect(screen.getByRole('link', { name: 'See what changed' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /In progress/ }))
    expect(names()).toEqual(['Hazmat Awareness'])
  })

  it('reads the filter from the link', async () => {
    show('/action-needed?show=all')
    await screen.findByTestId('problem-list')
    expect(names()).toHaveLength(4)
  })
})

describe('Opening a problem feels instant', () => {
  it('starts loading the problem and its options when the pointer rests on it', async () => {
    const fetch = fakeFetch({ '/api/alerts': { items: ITEMS, total: ITEMS.length, limit: 100, offset: 0 } })
    render(<Providers><MemoryRouter initialEntries={['/action-needed']}><AlertsPage /></MemoryRouter></Providers>)
    await screen.findByTestId('problem-list')
    fireEvent.mouseEnter(screen.getByRole('link', { name: 'Choose an option' }))
    await waitFor(() => {
      const urls = fetch.mock.calls.map(([u]) => String(u))
      expect(urls.some((u) => u.endsWith('/api/alerts/2'))).toBe(true)
      expect(urls.some((u) => u.endsWith('/api/alerts/2/plans'))).toBe(true)
    })
  })
})
