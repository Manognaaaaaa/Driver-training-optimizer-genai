// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RankedPlan } from '../../lib/inbox'
import type { PlanScores } from '../../lib/planner'
import { ChangesDrawer } from './ChangesDrawer'
import { PlanCard } from './PlanCard'

afterEach(cleanup)

const scores: PlanScores = {
  expected_gain: 14.6, p_hit_before: 0.05, p_hit_after: 0.72, n_moves: 8, n_enrolls: 48, n_new_sessions: 4,
  trainer_hours: 8, fairness_gap: 6, changes_by_shift: { day: 20, night: 18, rotating: 18 }, changes_by_depot: { 'Al Quoz': 28, 'Jebel Ali': 28 },
}

const option = (over: Partial<RankedPlan> = {}): RankedPlan => ({
  id: 2, rank: 1, tag: 'Highest chance of hitting target', extra_tags: [], source: 'solver', status: 'proposed', scores,
  headline: null, tradeoff: null, violations: [], actions: [], ...over,
})

function renderCard(plan: RankedPlan, recommended = false, onShowChanges = () => {}) {
  return render(
    <MemoryRouter>
      <PlanCard plan={plan} canDecide recommended={recommended} onApprove={() => {}} onReject={() => {}} onShowChanges={onShowChanges} />
    </MemoryRouter>,
  )
}

describe('PlanCard', () => {
  it('shows the plain title, the chance before and after, and what it does', () => {
    renderCard(option(), true)
    expect(screen.getByRole('heading', { name: 'Best chance' })).toBeTruthy()
    expect(screen.getByTestId('recommended').textContent).toContain('Recommended')
    expect(screen.getByTestId('chance-before').textContent).toBe('5%')
    expect(screen.getByTestId('chance-after').textContent).toBe('72%')
    expect(within(screen.getByTestId('change-lines')).getAllByRole('listitem').map((li) => li.textContent))
      .toEqual(['Books 48 more drivers', 'Moves 8 drivers to better times', 'Adds 4 sessions'])
    expect(screen.getByTestId('fairness').textContent).toBe('Changes are spread fairly.')
    expect(screen.getByRole('button', { name: 'Use this option' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Not this one' })).toBeTruthy()
  })

  it('has no ribbon unless recommended, and warns when one shift takes most changes', () => {
    renderCard(option({ scores: { ...scores, changes_by_shift: { night: 40, day: 4 } } }))
    expect(screen.queryByTestId('recommended')).toBeNull()
    expect(screen.getByTestId('fairness').textContent).toContain('Most changes fall on night shift.')
  })

  it('rewrites technical words in the AI-written headline and trade-off', () => {
    renderCard(option({ headline: 'This plan adds 2 sessions.', tradeoff: 'Same gain as plan 1 but only 18 changes and 2 new sessions.' }))
    expect(screen.getByText('This option adds 2 sessions.')).toBeTruthy()
    expect(screen.getByText(/Same gain as option 1 but only 18 changes/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\bplan 1\b|This plan/i)
  })

  it('opens every change, grouped by day', () => {
    const show = vi.fn()
    const plan = option({
      actions: [
        { type: 'enroll_driver', to: 'new session Mon 8 Jun, 14:00', text: 'Book Nadeem Khan (D0029) into Fuel Efficiency, the new session on Mon 8 Jun, 14:00' },
        { type: 'add_session', start: '2026-05-25T14:00:00', text: 'Add a new Fuel Efficiency session, Mon 25 May, 14:00' } as never,
      ],
    })
    renderCard(plan, false, show)
    fireEvent.click(screen.getByRole('button', { name: 'See every change (2)' }))
    expect(show).toHaveBeenCalled()
    cleanup()
    render(<ChangesDrawer plan={plan} onClose={() => {}} />)
    const days = within(screen.getByTestId('changes-by-day')).getAllByRole('heading').map((h) => h.textContent)
    expect(days).toEqual(['Mon 25 May', 'Mon 8 Jun'])
    expect(screen.getByText(/Book Nadeem Khan \(D0029\)/)).toBeTruthy()
  })
})
