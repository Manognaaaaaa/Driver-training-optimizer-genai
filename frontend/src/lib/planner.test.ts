import { describe, expect, it } from 'vitest'
import { LEVER_LABELS, makingStage, SPEC_STATUS, capsText, isRunning, leverLabel, progressText, sourceLabel, weightShares, type PlannerRun } from './planner'

describe('planner helpers', () => {
  it('labels every lever and falls back for unknown ones', () => {
    expect(Object.keys(LEVER_LABELS)).toHaveLength(6)
    expect(leverLabel('add_sessions')).toBe('Add sessions')
    expect(leverLabel('teleport_drivers')).toBe('teleport drivers')
  })

  it('turns weights into shares of 100%', () => {
    const shares = weightShares({ gap_closed: 0.6, p_hit: 0.2, changes: 0.2 })
    expect(shares.map((s) => s.key)).toEqual(['gap_closed', 'p_hit', 'changes', 'trainer_load', 'fairness'])
    expect(shares[0].share).toBeCloseTo(0.6)
    expect(shares.reduce((a, s) => a + s.share, 0)).toBeCloseTo(1)
    expect(weightShares(undefined).every((s) => s.share === 0)).toBe(true)
  })

  it('words the caps', () => {
    expect(capsText({ max_new_sessions: 0, max_moves_per_driver: 0, max_group_share: 1 })).toEqual(['No new sessions', 'No moves'])
    expect(capsText({ max_new_sessions: 1, max_moves_per_driver: 1, max_group_share: 0.5 })).toEqual([
      'Up to 1 new session',
      'Booked drivers may be moved',
      'No shift or depot takes more than 50% of changes',
    ])
  })

  it('names sources and statuses', () => {
    expect(sourceLabel('llm')).toBe('AI')
    expect(sourceLabel('fallback')).toBe('Built-in')
    expect(SPEC_STATUS.replaced.label).toBe('Replaced')
  })

  it('describes progress', () => {
    const run = { status: 'running', progress: { stage: 'solving', round: 1, solved: 2, total: 6 } } as PlannerRun
    expect(isRunning(run)).toBe(true)
    expect(progressText(run)).toBe('Building and checking options: 2 of 6')
    expect(isRunning({ status: 'done' })).toBe(false)
  })
})

describe('makingStage', () => {
  it('maps the search progress onto the five stages', () => {
    expect(makingStage(undefined)).toBe(0)
    expect(makingStage({ stage: 'preparing' })).toBe(0)
    expect(makingStage({ stage: 'asking' })).toBe(1)
    expect(makingStage({ stage: 'refining', round: 2 })).toBe(1)
    expect(makingStage({ stage: 'solving', solved: 2, total: 6 })).toBe(2)
    expect(makingStage({ stage: 'reviewing' })).toBe(3)
    expect(makingStage({ stage: 'explaining' })).toBe(4)
  })
})
