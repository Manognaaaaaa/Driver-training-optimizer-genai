import { describe, expect, it } from 'vitest'
import type { Metric, RaiMetrics } from './responsibleAi'
import { buildScorecard, lightFor, worstStatus } from './scorecard'

const metric = (key: string, over: Partial<Metric> = {}): Metric => ({
  key, label: key, value: 1, n: 10, unit: 'rate', target: 0.9, direction: 'min', status: 'green', note: null, link: null, ...over,
})

const count = (key: string, value: number | null, status: Metric['status']): Metric =>
  metric(key, { unit: 'count', value, target: 0, direction: 'max', status })

const data = (metrics: Metric[]): RaiMetrics => ({
  groups: [{ key: 'all', title: 'All', metrics }],
  status_counts: { green: 0, amber: 0, red: 0, no_data: 0 },
  leakage: { stored: [], templates: {} },
  llm: { by_provider: {}, by_task: {}, by_status: {}, calls: 0 },
})

describe('scorecard', () => {
  it('builds seven tiles in a fixed order and puts the rest in "All checks"', () => {
    const card = buildScorecard(data([
      count('solver_checker_disagreements', 0, 'green'),
      count('prompt_leaks', 0, 'green'),
      count('template_leaks', 0, 'green'),
      metric('explainer_first_try', { value: 0.95 }),
      metric('parser_entity_accuracy', { value: 0.92 }),
      metric('spec_validity', { value: 0.8, status: 'red' }),
      count('fairness_flags', 0, 'green'),
      metric('llm_failure_rate', { value: 0.02, target: 0.05, direction: 'max' }),
      metric('cache_hit_rate'),
      metric('explainer_retry'),
    ]))
    expect(card.tiles.map((t) => t.title)).toEqual([
      'The AI never books someone who breaks a rule',
      'Personal details never reach the AI',
      'AI messages match the app’s numbers',
      'Typed messages are understood correctly',
      'The AI’s ideas can be used',
      'Changes fall fairly on every group',
      'The AI answers when asked',
    ])
    expect(card.others.map((m) => m.key)).toEqual(['cache_hit_rate', 'explainer_retry'])
    expect(card.summary).toBe('6 of 7 checks on target.')
    const ideas = card.tiles[4]
    expect(ideas.light).toBe('red')
    expect(ideas.value).toBe('80%')
    expect(ideas.target).toBe('Target: at least 90%')
    expect(card.tiles[6].target).toBe('Target: at least 95%')
  })

  it('adds the two privacy counts and takes the worse light', () => {
    const card = buildScorecard(data([count('prompt_leaks', 2, 'red'), count('template_leaks', 1, 'amber')]))
    const t = card.tiles.find((x) => x.id === 'privacy')!
    expect(t.value).toBe('3')
    expect(t.target).toBe('Target: 0')
    expect(t.light).toBe('red')
    expect(t.metrics).toHaveLength(2)
  })

  it('shows grey for checks with no data, and says so in the summary', () => {
    const card = buildScorecard(data([metric('spec_validity', { value: null, status: 'no_data' })]))
    expect(card.tiles.every((t) => t.light === 'grey')).toBe(true)
    expect(card.tiles[4].value).toBe('-')
    expect(card.summary).toBe('0 of 7 checks on target. 7 have no data yet.')
  })

  it('ranks lights', () => {
    expect(worstStatus(['green', 'no_data', 'amber'])).toBe('amber')
    expect(worstStatus(['no_data'])).toBe('no_data')
    expect(lightFor('no_data')).toBe('grey')
  })
})

describe('the "AI answers" tile', () => {
  it('shows the answer rate, not the failure rate', () => {
    const m = { key: 'llm_failure_rate', label: 'LLM failure rate', value: 0.99, n: 100, unit: 'rate' as const, target: 0.05, direction: 'max' as const, status: 'red' as const, note: '', link: null }
    const tile = buildScorecard({ groups: [{ title: 'x', metrics: [m] }] } as never).tiles.find((t) => t.id === 'answers')!
    expect(tile.value).toBe('1%')
    expect(tile.target).toBe('Target: at least 95%')
    expect(tile.light).toBe('red')
  })
})
