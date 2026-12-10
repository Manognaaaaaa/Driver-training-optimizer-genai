import { describe, expect, it } from 'vitest'
import type { RankedPlan } from './inbox'
import type { PlanScores } from './planner'
import { actionDay, changeLines, fairnessLine, groupByDay, optionTitle, recommendedOption, verdict } from './options'

const scores = (over: Partial<PlanScores> = {}): PlanScores => ({
  expected_gain: 10, p_hit_before: 0.05, p_hit_after: 0.5, n_moves: 0, n_enrolls: 10, n_new_sessions: 1,
  trainer_hours: 3, fairness_gap: 5, changes_by_shift: { day: 4, night: 3, rotating: 3 }, changes_by_depot: { 'Al Quoz': 5, 'Jebel Ali': 5 },
  ...over,
})
const option = (id: number, after: number, over: Partial<PlanScores> = {}, status: RankedPlan['status'] = 'proposed'): RankedPlan => ({
  id, rank: id, tag: 'Fairest', extra_tags: [], source: 'solver', status, scores: scores({ p_hit_after: after, ...over }),
  headline: null, tradeoff: null, violations: [], actions: [],
})

describe('verdict', () => {
  it('has three bands on the best chance after', () => {
    expect(verdict(1).tone).toBe('success')
    expect(verdict(0.8)).toEqual({ tone: 'success', text: 'The best option should get this course to target.' })
    expect(verdict(0.79).tone).toBe('warning')
    expect(verdict(0.5)).toEqual({ tone: 'warning', text: 'The best option gives a fair chance. The app will keep watching.' })
    expect(verdict(0.49)).toEqual({ tone: 'danger', text: 'No option gets this course safely to target. Using the best one still helps.' })
  })
})

describe('optionTitle', () => {
  it('uses plain words for the tags', () => {
    expect(optionTitle('Highest chance of hitting target', 1)).toBe('Best chance')
    expect(optionTitle('Fewest changes', 2)).toBe('Fewest changes')
    expect(optionTitle('Fairest', 3)).toBe('Fairest')
    expect(optionTitle('Best plan for night shift', 1)).toBe('Best option for night shift')
    expect(optionTitle(null, 2)).toBe('Option 2')
  })
})

describe('changeLines', () => {
  it('writes one line per kind of change and skips zeros', () => {
    expect(changeLines({ n_enrolls: 48, n_moves: 8, n_new_sessions: 4 }).map((l) => l.text))
      .toEqual(['Books 48 more drivers', 'Moves 8 drivers to better times', 'Adds 4 sessions'])
    expect(changeLines({ n_enrolls: 1, n_moves: 0, n_new_sessions: 1 }).map((l) => l.text)).toEqual(['Books 1 more driver', 'Adds 1 session'])
    expect(changeLines({ n_enrolls: 0, n_moves: 1, n_new_sessions: 0 }).map((l) => l.text)).toEqual(['Moves 1 driver to better times'])
  })
})

describe('fairnessLine', () => {
  it('is fine when changes are spread', () => {
    expect(fairnessLine(scores())).toEqual({ warning: false, text: 'Changes are spread fairly.' })
  })
  it('warns when one shift or depot takes most changes', () => {
    expect(fairnessLine(scores({ changes_by_shift: { night: 21, day: 3 } }))).toEqual({ warning: true, text: 'Most changes fall on night shift.' })
    expect(fairnessLine(scores({ changes_by_depot: { 'Al Qusais': 9, 'Al Quoz': 1 } })).text).toBe('Most changes fall on drivers at Al Qusais.')
  })
  it('says nothing about a handful of changes', () => {
    expect(fairnessLine(scores({ changes_by_shift: { rotating: 4 }, changes_by_depot: { 'Al Quoz': 2, 'Al Qusais': 2 } })).warning).toBe(false)
  })
})

describe('recommendedOption', () => {
  const spread = { changes_by_shift: { day: 5, night: 5 } }
  const lopsided = { changes_by_shift: { night: 20 } }
  it('picks the highest chance among options with no fairness warning', () => {
    const plans = [option(1, 0.98, lopsided), option(2, 0.6, spread), option(3, 0.4, spread)]
    expect(recommendedOption(plans)?.id).toBe(2)
  })
  it('falls back to the highest chance when every option has a warning', () => {
    expect(recommendedOption([option(1, 0.7, lopsided), option(2, 0.9, lopsided)])?.id).toBe(2)
  })
  it('only looks at options still open to choose', () => {
    expect(recommendedOption([option(1, 0.9, spread, 'approved'), option(2, 0.5, spread)])?.id).toBe(2)
    expect(recommendedOption([option(1, 0.9, spread, 'rejected')])).toBeNull()
  })
})

describe('groupByDay', () => {
  it('groups changes by the day of their session, earliest first', () => {
    const groups = groupByDay([
      { type: 'enroll_driver', to: 'new session Mon 8 Jun, 14:00, Al Quoz Room B', text: 'Book A' },
      { type: 'add_session', start: '2026-05-25T14:00:00', text: 'Add a session' } as never,
      { type: 'move_driver', from: 'Thu 21 May', to: 'First Aid, Mon 25 May, 09:00', text: 'Move B' },
      { type: 'enroll_driver', text: 'Book C' },
    ])
    expect(groups.map((g) => [g.day, g.actions.map((a) => a.text)])).toEqual([
      ['Mon 25 May', ['Add a session', 'Move B']],
      ['Mon 8 Jun', ['Book A']],
      ['Other changes', ['Book C']],
    ])
  })
  it('reads the day from a new session start', () => {
    expect(actionDay({ type: 'add_session', start: '2026-06-03T14:00:00' } as never)).toBe('Wed 3 Jun')
  })
})
