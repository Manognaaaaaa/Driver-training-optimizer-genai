// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { RankedPlan } from '../../lib/inbox'
import type { PlanScores } from '../../lib/planner'
import { PlanCard } from './PlanCard'

afterEach(cleanup)

const scores: PlanScores = {
  expected_gain: 14.6, p_hit_before: 0.05, p_hit_after: 0.72, n_moves: 0, n_enrolls: 18, n_new_sessions: 2,
  trainer_hours: 8, fairness_gap: 6, changes_by_shift: { day: 6, night: 6, rotating: 6 }, changes_by_depot: { 'Al Quoz': 18 },
}

const option = (text: Partial<RankedPlan>): RankedPlan => ({
  id: 2, rank: 2, tag: 'fewest_changes', extra_tags: [], source: 'solver', status: 'proposed', scores,
  headline: null, tradeoff: null, violations: [], actions: [], ...text,
})

describe('PlanCard', () => {
  it('rewrites technical words in the AI-written headline and trade-off', () => {
    render(
      <PlanCard
        plan={option({ headline: 'This plan adds 2 sessions.', tradeoff: 'Same gain as plan 1 but only 18 changes and 2 new sessions.' })}
        canDecide recommended={false} onApprove={() => {}} onReject={() => {}}
      />,
    )
    expect(screen.getByText('This option adds 2 sessions.')).toBeTruthy()
    expect(screen.getByText(/Same gain as option 1 but only 18 changes/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\bplan 1\b|This plan/i)
  })
})
