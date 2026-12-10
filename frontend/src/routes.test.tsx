// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { LegacyRedirect } from './components/LegacyRedirect'
import { APP_ROUTES, LEGACY_REDIRECTS } from './routes'

function Where() {
  const l = useLocation()
  return <p data-testid="where">{l.pathname + l.search + l.hash}</p>
}

function landOn(url: string): string {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        {LEGACY_REDIRECTS.map(({ from, to, query }) => <Route key={from} path={from} element={<LegacyRedirect to={to} query={query} />} />)}
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  )
  const where = screen.getByTestId('where').textContent ?? ''
  cleanup()
  return where
}

afterEach(cleanup)

describe('old addresses', () => {
  it.each([
    ['/alerts', '/action-needed'],
    ['/alerts/12', '/action-needed/12'],
    ['/alerts?status=all&id=4', '/action-needed?status=all&id=4'],
    ['/disruptions?open=9', '/report?open=9'],
    ['/calendar?sessions=3,10', '/schedule?sessions=3%2C10'],
    ['/master-data', '/people'],
    ['/responsible-ai', '/ai-checks'],
    ['/fairness', '/ai-checks?tab=fairness'],
    ['/audit-log?run=5#top', '/activity?run=5#top'],
    ['/llm-usage', '/ai-usage'],
    ['/simulation', '/demo'],
    ['/dashboard', '/'],
  ])('%s goes to %s', (from, to) => {
    expect(landOn(from)).toBe(to)
  })

  it('never redirects to a page that does not exist', () => {
    const paths = APP_ROUTES.map((r) => r.path)
    for (const r of LEGACY_REDIRECTS) expect(paths, r.to).toContain(r.to)
  })

  it('leaves new addresses alone', () => {
    expect(landOn('/action-needed/3')).toBe('/action-needed/3')
  })
})
