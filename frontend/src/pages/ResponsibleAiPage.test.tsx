// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { Providers, fakeFetch } from '../test/fakeApi'
import AiChecksPage from './AiChecksPage'

globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver

afterEach(cleanup)

const m = (key: string, value: number | null, status: string, over: Record<string, unknown> = {}) => ({
  key, label: `Label of ${key}`, value, n: 40, unit: 'rate', target: 0.9, direction: 'min', status, note: null, link: null, ...over,
})
const c = (key: string, value: number, status = 'green') => m(key, value, status, { unit: 'count', target: 0, direction: 'max' })

const METRICS = {
  groups: [
    { key: 'solver', title: 'Solver vs constraint checker', metrics: [c('solver_checker_disagreements', 0)] },
    { key: 'privacy', title: 'Privacy', metrics: [c('prompt_leaks', 0), c('template_leaks', 0)] },
    { key: 'grounding', title: 'Explainer', metrics: [m('explainer_first_try', 0.96, 'green'), m('explainer_retry', 0.04, 'green')] },
    { key: 'parser', title: 'Parser', metrics: [m('parser_entity_accuracy', null, 'no_data')] },
    { key: 'strategist', title: 'Strategist agent', metrics: [m('spec_validity', 0.7, 'red')] },
    { key: 'fairness', title: 'Fairness', metrics: [c('fairness_flags', 0)] },
    { key: 'reliability', title: 'LLM reliability', metrics: [m('llm_failure_rate', 0.02, 'green', { target: 0.05, direction: 'max' })] },
  ],
  status_counts: { green: 7, amber: 0, red: 1, no_data: 1 },
  leakage: { stored: [], templates: {} },
  llm: { by_provider: { groq: 4, gemini: 3 }, by_task: { strategist: 5 }, by_status: {}, calls: 7 },
}

function show() {
  fakeFetch({ '/api/responsible-ai/metrics': METRICS })
  return render(<Providers><MemoryRouter initialEntries={['/ai-checks']}><AiChecksPage /></MemoryRouter></Providers>)
}

describe('AI checks scorecard', () => {
  it('shows the Scorecard and Fairness tabs', async () => {
    show()
    expect(screen.getByRole('tab', { name: 'Scorecard' })).toHaveProperty('ariaSelected', 'true')
    expect(screen.getByRole('tab', { name: 'Fairness' })).toBeTruthy()
    await screen.findByTestId('scorecard-summary')
  })

  it('renders seven tiles with a traffic light, title, value and target', async () => {
    show()
    expect((await screen.findByTestId('scorecard-summary')).textContent).toBe('5 of 7 checks on target. 1 has no data yet.')
    const tiles = screen.getAllByTestId('score-tile')
    expect(tiles).toHaveLength(7)

    const ideas = tiles[4]
    expect(ideas.dataset.light).toBe('red')
    expect(within(ideas).getByRole('img', { name: 'Needs a look' })).toBeTruthy()
    expect(within(ideas).getByRole('heading', { name: 'The AI’s ideas can be used' })).toBeTruthy()
    expect(within(ideas).getByText('70%')).toBeTruthy()
    expect(within(ideas).getByText('Target: at least 90%')).toBeTruthy()
    expect(within(ideas).getByText(/What to do:/)).toBeTruthy()

    const privacy = tiles[1]
    expect(privacy.dataset.light).toBe('green')
    expect(within(privacy).getByRole('heading', { name: 'Personal details never reach the AI' })).toBeTruthy()
    expect(within(privacy).getByText('Target: 0')).toBeTruthy()
    expect(within(privacy).getByText('prompt_leaks')).toBeTruthy()
    expect(within(privacy).getByText('template_leaks')).toBeTruthy()

    expect(tiles[3].dataset.light).toBe('grey')
    expect(within(tiles[3]).getByRole('img', { name: 'No data yet' })).toBeTruthy()
  })

  it('folds the other checks away and drops the per-service counts', async () => {
    show()
    await screen.findByTestId('scorecard-summary')
    expect(screen.getByText('All checks (1 more)')).toBeTruthy()
    expect(screen.getByText('Problem messages that needed a second try')).toBeTruthy()
    expect(screen.queryByText(/groq/)).toBeNull()
    expect(screen.queryByText(/by service/i)).toBeNull()
  })

  it('opens the Fairness tab from ?tab=fairness, with a one-line summary', async () => {
    const row = (group: string, ratio: number, flag = false) => ({ group, burden: 2, pool: 10, burden_share: 0.3, pool_share: 0.2, ratio, flag })
    fakeFetch({
      '/api/fairness/summary': {
        scope: 'approved', flag_ratio: 1.25, plans: [], n_plans: 2, total_burden: 12,
        groups: { shift: [row('day', 0.8), row('rotating', 1.6, true)], depot: [row('Al Quoz', 1)], nationality: [] },
        flagged: [{ ...row('rotating', 1.6, true), type: 'shift' }], worst: { ratio: 1.6, type: 'shift', group: 'rotating' },
      },
    })
    render(<Providers><MemoryRouter initialEntries={['/ai-checks?tab=fairness']}><AiChecksPage /></MemoryRouter></Providers>)
    expect(screen.getByRole('tab', { name: 'Fairness' })).toHaveProperty('ariaSelected', 'true')
    expect(screen.getByRole('heading', { name: 'Is the extra load shared fairly?' })).toBeTruthy()
    expect(await screen.findByText('Rotating-shift drivers carry more changes than their share.')).toBeTruthy()
    expect(screen.getByText('Nationality is never sent to the AI.')).toBeTruthy()
  })
})
