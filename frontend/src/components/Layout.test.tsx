// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { APP_ROUTES, NAV_GROUPS } from '../routes'
import { DEMO_API, Providers, fakeFetch } from '../test/fakeApi'
import { HelpProvider } from './help/HelpContext'
import { Shell } from './Layout'

function renderShell(path = '/') {
  return render(
    <Providers>
      <MemoryRouter initialEntries={[path]}>
        <HelpProvider autoTour={false}>
          <Routes>
            <Route element={<Shell />}>
              <Route path="*" element={<h1>Page</h1>} />
            </Route>
          </Routes>
        </HelpProvider>
      </MemoryRouter>
    </Providers>,
  )
}

beforeEach(() => { localStorage.clear(); fakeFetch(DEMO_API) })
afterEach(cleanup)

describe('sidebar', () => {
  it('shows every group with its pages, in plain words', () => {
    renderShell()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(NAV_GROUPS).toEqual(['Today', 'Plan', 'Trust', 'Demo'])
    for (const group of NAV_GROUPS) {
      const g = within(nav).getByRole('group', { name: group })
      for (const r of APP_ROUTES.filter((x) => x.group === group)) {
        expect(within(g).getByRole('link', { name: new RegExp(`^${r.label}`) })).toBeTruthy()
      }
    }
    const labels = APP_ROUTES.filter((r) => r.group).map((r) => r.label)
    expect(labels).toEqual([
      'Home', 'Action needed', 'Report a problem',
      'Schedule', 'Courses', 'People and rooms', 'Reminders',
      'AI checks', 'Activity history', 'AI usage',
      'Demo controls',
    ])
  })

  it('counts what is waiting on Action needed and Report a problem', async () => {
    renderShell()
    expect(await screen.findByRole('link', { name: 'Action needed, 2 waiting for you' })).toBeTruthy()
    expect(await screen.findByRole('link', { name: 'Report a problem, 1 waiting for a check' })).toBeTruthy()
  })

  it('highlights the page you are on', () => {
    renderShell('/schedule')
    expect(screen.getByRole('link', { name: 'Schedule' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Home' }).getAttribute('aria-current')).toBeNull()
  })

  it('collapses to icons only, keeps names for screen readers, and remembers the choice', () => {
    renderShell()
    const sidebar = screen.getByTestId('sidebar')
    expect(sidebar.dataset.collapsed).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Show menu icons only' }))
    expect(sidebar.dataset.collapsed).toBe('true')
    expect(screen.getByRole('link', { name: 'Schedule' }).getAttribute('title')).toBe('Schedule')
    expect(localStorage.getItem('training-optimiser.sidebar')).toBe('collapsed')
    cleanup()
    renderShell()
    expect(screen.getByTestId('sidebar').dataset.collapsed).toBe('true')
  })
})

describe('top bar', () => {
  it('shows the demo date pill linking to Demo controls, and a Help button', async () => {
    renderShell()
    const pill = screen.getByTestId('sim-date')
    await waitFor(() => expect(pill.textContent).toBe('Today (demo): Thu 26 Mar 2026'))
    expect(pill.getAttribute('href')).toBe('/demo')
    fireEvent.click(screen.getByRole('button', { name: 'Help' }))
    expect(screen.getByTestId('help-panel')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Show me around' })).toBeTruthy()
    expect(screen.getByText('How a problem gets fixed')).toBeTruthy()
  })

  it('shows the offline banner only when the server cannot be reached', async () => {
    renderShell()
    await waitFor(() => expect(screen.getByTestId('sim-date').textContent).toContain('26 Mar'))
    expect(screen.queryByRole('alert')).toBeNull()
    cleanup()
    const { '/api/health': _gone, ...rest } = DEMO_API
    void _gone
    fakeFetch(rest)
    renderShell()
    expect((await screen.findByRole('alert')).textContent).toBe("Can't reach the server. Data may be out of date.")
  })
})

describe('skip link', () => {
  it('is the first thing a keyboard reaches and moves focus to the page', async () => {
    renderShell()
    const skip = screen.getByRole('link', { name: 'Skip to main content' })
    fireEvent.click(skip)
    expect(document.activeElement?.id).toBe('main')
  })
})
