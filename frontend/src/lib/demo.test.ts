import { describe, expect, it } from 'vitest'
import { demoSteps, pastWeeks } from './demo'
import type { Alert } from './tracking'

const alert = (id: number, status: string) => ({ id, status }) as unknown as Alert

describe('guided demo', () => {
  it('knows when 20 weeks have passed', () => {
    expect(pastWeeks('2026-05-20T00:00:00', 20)).toBe(false)
    expect(pastWeeks('2026-05-21T00:00:00', 20)).toBe(true)
  })

  it('ticks steps off from the alerts and points at the right alert', () => {
    const fresh = demoSteps('2026-01-01T00:00:00', [])
    expect(fresh.map((s) => s.done)).toEqual([false, false, false, false, false])
    expect(fresh[1].to).toBe('/action-needed')
    const ready = demoSteps('2026-06-01T00:00:00', [alert(3, 'open'), alert(5, 'plans_ready')])
    expect(ready.map((s) => s.done)).toEqual([true, true, true, false, false])
    expect(ready[3].to).toBe('/action-needed/5')
    const approved = demoSteps('2026-06-01T00:00:00', [alert(5, 'approved')])
    expect(approved[3].done).toBe(true)
  })
})
