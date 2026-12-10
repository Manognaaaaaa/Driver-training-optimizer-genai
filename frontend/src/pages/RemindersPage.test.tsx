// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { Providers, fakeFetch } from '../test/fakeApi'
import RemindersPage from './RemindersPage'

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

afterEach(cleanup)

const stats = (rate: number) => ({ count: 120, attended: 66, no_show: 34, upcoming: 20, cancelled: 0, finished: 100, show_up_rate: rate })
const row = (id: number, group: string, text: string | null, outcome: string) => ({
  id, group, status: 'sent', source: text ? 'llm' : null, text, predicted_show_up: 0.5, week: '2026-03-21', sim_time: null,
  driver: { name: 'Aisha Khan', employee_code: 'D001', shift: 'day' }, course: 'First Aid', session_start: '2026-03-25T09:00:00', outcome,
})

describe('Reminders page', () => {
  it('leads with the result and shows reminders as message bubbles', async () => {
    fakeFetch({
      '/api/reminders/summary': {
        groups: { treatment: stats(0.66), control: stats(0.61) },
        difference: { difference: 0.05, low: 0.01, high: 0.09, se: 0.02 }, configured_effect: 0.08, threshold: 0.7,
        messages: { llm: 3, template: 1 }, weeks: [],
      },
      '/api/reminders?': { items: [row(1, 'treatment', 'See you Wednesday at 09:00!', 'attended'), row(2, 'control', null, 'no_show')], total: 2, limit: 20, offset: 0 },
    })
    render(<Providers><MemoryRouter><RemindersPage /></MemoryRouter></Providers>)
    expect(await screen.findByText('Drivers who got a reminder turned up 66% of the time, against 61% without (about 5 points more).')).toBeTruthy()
    const bubbles = await screen.findAllByTestId('reminder')
    expect(within(bubbles[0]).getByText('See you Wednesday at 09:00!')).toBeTruthy()
    expect(within(bubbles[0]).getByText('Aisha')).toBeTruthy()
    expect(within(bubbles[0]).getByText('Came')).toBeTruthy()
    expect(within(bubbles[1]).getByText('No reminder: comparison group')).toBeTruthy()
    expect(within(bubbles[1]).getByText('Missed')).toBeTruthy()
    expect(screen.getByText('How the reminders were sent')).toBeTruthy()
  })
})
