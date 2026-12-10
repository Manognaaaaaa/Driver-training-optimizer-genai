// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TOUR_KEY, TOUR_STEPS } from '../../lib/tour'
import { DEMO_API, Providers, fakeFetch } from '../../test/fakeApi'
import { HelpProvider, useHelp } from './HelpContext'
import { HelpPanel } from './HelpPanel'
import { Tour } from './Tour'

function OpenHelp() {
  const { openHelp } = useHelp()
  return <button type="button" onClick={openHelp}>Open help</button>
}

function renderApp() {
  return render(
    <Providers>
      <MemoryRouter>
        <HelpProvider>
          <OpenHelp />
          <HelpPanel />
          <Tour />
        </HelpProvider>
      </MemoryRouter>
    </Providers>,
  )
}

beforeEach(() => { localStorage.clear(); fakeFetch(DEMO_API) })
afterEach(cleanup)

describe('first-visit tour', () => {
  it('has 5 one-sentence steps', () => {
    expect(TOUR_STEPS.map((s) => s.target)).toEqual(['home', 'problems', 'option', 'report', 'demo'])
    for (const s of TOUR_STEPS) expect(s.text.split(/[.!?](\s|$)/).filter((x) => x.trim()).length, s.text).toBe(1)
  })

  it('shows on the first visit and steps forward and back', () => {
    renderApp()
    expect(screen.getByText('Step 1 of 5')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Step 2 of 5')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('Step 1 of 5')).toBeTruthy()
  })

  it('can be skipped, and does not show again', () => {
    renderApp()
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }))
    expect(screen.queryByTestId('tour')).toBeNull()
    expect(localStorage.getItem(TOUR_KEY)).toBe('done')
    cleanup()
    renderApp()
    expect(screen.queryByTestId('tour')).toBeNull()
  })

  it('Escape skips it too', () => {
    renderApp()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('tour')).toBeNull()
    expect(localStorage.getItem(TOUR_KEY)).toBe('done')
  })

  it('"Show me around" in the help panel starts it again from step 1', () => {
    localStorage.setItem(TOUR_KEY, 'done')
    renderApp()
    expect(screen.queryByTestId('tour')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open help' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show me around' }))
    expect(screen.queryByTestId('help-panel')).toBeNull()
    expect(screen.getByText('Step 1 of 5')).toBeTruthy()
  })
})
