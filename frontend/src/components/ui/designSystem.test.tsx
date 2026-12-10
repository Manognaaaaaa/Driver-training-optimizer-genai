// Render tests for the design-system pieces whose colours and states carry meaning.
// Rendered to HTML with react-dom/server, so the tests need no browser environment.
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChanceMeter, chanceBand } from './ChanceMeter'
import { STATUSES, STATUS_KEYS, TONE_CLASSES, statusForAlert, statusForRisk } from './status'
import { StatusPill } from './StatusPill'
import { StepBar, stepState } from './StepBar'

const html = (el: ReactElement) => renderToStaticMarkup(el)

describe('StatusPill', () => {
  it.each(STATUS_KEYS)('%s has a label, a colour and an icon', (key) => {
    const def = STATUSES[key]
    expect(def.label.trim()).not.toBe('')
    const out = html(<StatusPill status={key} />)
    expect(out).toContain(`>${def.label}</span>`)
    expect(out).toContain(TONE_CLASSES[def.tone].pill)
    expect(out).toMatch(/<svg[^>]*aria-hidden="true"/)
  })

  it('uses one colour per meaning', () => {
    expect(STATUSES.on_track.tone).toBe('ok')
    expect(STATUSES.watch.tone).toBe('watch')
    expect(STATUSES.behind.tone).toBe('behind')
    expect(STATUSES.info.tone).toBe('info')
    expect(STATUSES.done.tone).toBe('done')
    expect(STATUSES.inactive.tone).toBe('done')
    expect(STATUSES.needs_check.tone).toBe('action')
  })

  it('labels are unique, so two statuses never read the same', () => {
    const labels = STATUS_KEYS.map((k) => STATUSES[k].label)
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('maps API risk levels and alert statuses', () => {
    expect(statusForRisk('high')).toBe('behind')
    expect(statusForRisk('medium')).toBe('watch')
    expect(statusForRisk('low')).toBe('on_track')
    expect(statusForAlert('plans_ready')).toBe('plans_ready')
    expect(statusForAlert('no_valid_plans')).toBe('no_plans')
  })

  it('lets a page change the words but not the colour', () => {
    const out = html(<StatusPill status="behind" label="2 courses behind" />)
    expect(out).toContain('2 courses behind')
    expect(out).toContain(TONE_CLASSES.behind.pill)
  })
})

describe('ChanceMeter', () => {
  it('colours by band: under 50 % red, 50 to 80 % amber, over 80 % green', () => {
    expect(chanceBand(0.3)).toBe('low')
    expect(chanceBand(0.499)).toBe('low')
    expect(chanceBand(0.5)).toBe('mid')
    expect(chanceBand(0.8)).toBe('mid')
    expect(chanceBand(0.81)).toBe('high')
    expect(html(<ChanceMeter after={0.3} />)).toContain('bg-behind')
    expect(html(<ChanceMeter after={0.65} />)).toContain('bg-amber-500')
    expect(html(<ChanceMeter after={0.9} />)).toContain('bg-ok')
  })

  it('shows before and after markers and both values', () => {
    const out = html(<ChanceMeter before={0.05} after={0.91} />)
    expect(out).toContain('data-marker="before"')
    expect(out).toContain('data-marker="after"')
    expect(out).toMatch(/data-testid="chance-before">5%</)
    expect(out).toMatch(/data-testid="chance-after">91%</)
    expect(out).toContain('left:5%')
    expect(out).toContain('width:91%')
  })

  it('without a before value shows one marker and one value', () => {
    const out = html(<ChanceMeter after={0.4} />)
    expect(out).not.toContain('data-marker="before"')
    expect(out).not.toContain('chance-before')
  })
})

describe('StepBar', () => {
  const steps = [{ label: 'Found' }, { label: 'Planning' }, { label: 'Your decision', hint: 'Pick a plan' }, { label: 'Done' }]

  it('marks steps done, current and upcoming', () => {
    expect([0, 1, 2, 3].map((i) => stepState(i, 2))).toEqual(['done', 'done', 'current', 'upcoming'])
    const out = html(<StepBar steps={steps} current={2} />)
    expect(out.match(/data-state="done"/g)).toHaveLength(2)
    expect(out.match(/data-state="current"/g)).toHaveLength(1)
    expect(out.match(/data-state="upcoming"/g)).toHaveLength(1)
    expect(out.match(/aria-current="step"/g)).toHaveLength(1)
  })

  it('shows the hint only for the current step', () => {
    expect(html(<StepBar steps={steps} current={2} />)).toContain('Pick a plan')
    expect(html(<StepBar steps={steps} current={1} />)).not.toContain('Pick a plan')
  })

  it('can show every step done', () => {
    const out = html(<StepBar steps={steps} current={steps.length} />)
    expect(out.match(/data-state="done"/g)).toHaveLength(4)
    expect(out).not.toContain('aria-current')
  })
})
