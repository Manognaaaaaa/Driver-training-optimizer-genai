// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../components/ui'
import type { PlanScores } from '../lib/planner'
import { Providers, fakeFetch } from '../test/fakeApi'
import AlertDetailPage from './AlertDetailPage'

afterEach(cleanup)

const page = <T,>(items: T[]) => ({ items, total: items.length, limit: 20, offset: 0 })

const scores = (after: number, over: Partial<PlanScores> = {}): PlanScores => ({
  expected_gain: 14, p_hit_before: 0.05, p_hit_after: after, n_moves: 8, n_enrolls: 48, n_new_sessions: 4, trainer_hours: 8,
  fairness_gap: 4, changes_by_shift: { day: 20, night: 20, rotating: 16 }, changes_by_depot: { 'Al Quoz': 28, 'Jebel Ali': 28 }, ...over,
})
const option = (id: number, rank: number, tag: string, after: number, status = 'proposed', over: Partial<PlanScores> = {}) => ({
  id, rank, tag, extra_tags: [], source: 'solver', status, scores: scores(after, over), headline: null, tradeoff: null, violations: [], actions: [],
})

const alert = (status: string, p_hit = 0.05) => ({
  id: 7, course_id: 2, course_code: 'FE', course_name: 'Fuel Efficiency', status, risk_level: 'high', shortfall_type: 'attendance_gap', stale: false,
  age_days: 77, updated_at: '', details: { attended: 47, target: 140, projected: 125, low: 112, high: 139, p_hit, reasons: [{ code: 'behind_pace', value: 47, expected: 51 }] },
})

const message = { title: 'Fuel Efficiency may miss its target', summary: 'Drivers are not turning up.', bullets: [], plans: [], source: 'llm', grounding: { ok: true, attempts: 1, problems: [] }, llm_call_id: 1, prompt_version: 'v1', run_id: 3 }

function show(a: ReturnType<typeof alert>, plans: unknown) {
  fakeFetch({
    '/api/alerts/7': a,
    '/api/alerts/7/plans': plans,
    '/api/planner/runs?alert_id=7': [],
    '/api/audit?action=plans_ranked': page([{ sim_time: '2026-05-14T09:00:00' }]),
  })
  return render(
    <Providers><ToastProvider>
      <MemoryRouter initialEntries={['/action-needed/7']}>
        <Routes><Route path="/action-needed/:id" element={<AlertDetailPage />} /></Routes>
      </MemoryRouter>
    </ToastProvider></Providers>,
  )
}

const ready = (p_hit_before = 0.05) => ({
  alert_id: 7, alert_status: 'plans_ready', run_id: 3, latest_run_id: 3, message, approved: null,
  plans: [
    option(1, 1, 'Highest chance of hitting target', 0.99, 'proposed', { p_hit_before, changes_by_shift: { night: 50, day: 6 } }),
    option(2, 2, 'Fewest changes', 0.54, 'proposed', { p_hit_before }),
    option(3, 3, 'Fairest', 0.72, 'proposed', { p_hit_before }),
  ],
})

describe('Problem page', () => {
  it('shows the steps, the summary, the verdict and the recommended option', async () => {
    show(alert('plans_ready'), ready())
    expect(await screen.findByRole('heading', { name: 'Choose one option' })).toBeTruthy()
    expect(screen.getByText('Fuel Efficiency is behind: drivers are missing sessions.')).toBeTruthy()
    expect(screen.getByTestId('step-hint').textContent).toBe('Compare the options below and choose one.')
    expect(screen.getByText('The best option should get this course to target.')).toBeTruthy()
    expect(screen.getByText('Nothing changes until you choose. You can also say no to all.')).toBeTruthy()
    // "Best chance" puts most changes on night shift, so the fairest one with the highest chance is recommended.
    const cards = screen.getAllByTestId('option-card')
    expect(within(cards[2]).getByTestId('recommended')).toBeTruthy()
    expect(within(cards[0]).queryByTestId('recommended')).toBeNull()
    expect(screen.queryByText(/The numbers moved/)).toBeNull()
  })

  it('confirms with the before and after and the Google Calendar sentence', async () => {
    show(alert('plans_ready'), ready())
    const cards = await screen.findAllByTestId('option-card')
    fireEvent.click(within(cards[1]).getByRole('button', { name: 'Use this option' }))
    const dialog = await screen.findByRole('dialog')
    const summary = within(dialog).getByTestId('confirm-summary')
    expect(summary.textContent).toContain('Fewest changes')
    expect(within(summary).getByRole('row', { name: /Chance to hit the target/ }).textContent).toContain('5%54%')
    expect(within(summary).getByRole('row', { name: /New sessions/ }).textContent).toContain('adds 4')
    expect(within(summary).getByRole('row', { name: /Bookings/ }).textContent).toContain('adds 48')
    expect(summary.textContent).toContain('This updates the schedule and the Google Calendar.')
  })

  it('warns when the chance moved since the options were made', async () => {
    show(alert('plans_ready', 0.14), ready(0.08))
    expect(await screen.findByText('These options were made on Thu 14 May, when the chance was 8%. It is now 14%.')).toBeTruthy()
  })

  it('shows what changed once an option is in use, with a link to the schedule', async () => {
    show(alert('approved'), {
      alert_id: 7, alert_status: 'approved', run_id: 3, latest_run_id: 3, message,
      approved: { plan_id: 2, tag: 'Fewest changes', at: '2026-05-21T09:00:00', projected_before: 125, projected_after: 139, p_hit_before: 0.05, p_hit_after: 0.54,
        sessions_created: 4, bookings: 48, moves: 0, new_session_ids: [91, 90], changed_session_ids: [] },
      plans: [option(1, 1, 'Highest chance of hitting target', 0.99, 'superseded'), option(2, 2, 'Fewest changes', 0.54, 'approved')],
    })
    expect(await screen.findByText('Option in use: Fewest changes')).toBeTruthy()
    expect(screen.getByTestId('approved-lines').textContent).toContain('4 sessions added48 drivers booked')
    expect(screen.getByRole('link', { name: 'See it on the schedule' }).getAttribute('href')).toBe('/schedule?sessions=90,91')
    expect(screen.getByRole('heading', { name: 'The options' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Use this option' })).toBeNull()
  })
})
