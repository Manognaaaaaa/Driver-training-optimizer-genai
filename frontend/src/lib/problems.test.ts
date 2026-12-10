import { describe, expect, it } from 'vitest'
import { chanceNow, matches, nextStep, problemGroup, problemSentence, toFilter } from './problems'

describe('problem groups', () => {
  it('sorts each status into waiting, in progress or done', () => {
    expect(['open', 'plans_ready', 'no_valid_plans', 'rejected'].map((s) => problemGroup(s as never))).toEqual(['waiting', 'waiting', 'waiting', 'waiting'])
    expect(problemGroup('planning')).toBe('progress')
    expect(problemGroup('approved')).toBe('done')
    expect(problemGroup('resolved')).toBe('done')
  })
  it('reads the filter from the URL, waiting by default', () => {
    expect(toFilter(null)).toBe('waiting')
    expect(toFilter('done')).toBe('done')
    expect(toFilter('active')).toBe('all')
    expect(matches('all', 'resolved')).toBe(true)
    expect(matches('waiting', 'resolved')).toBe(false)
  })
})

describe('problemSentence', () => {
  it('says what is wrong in one sentence', () => {
    expect(problemSentence({ course_name: 'Fuel Efficiency', risk_level: 'high', shortfall_type: 'attendance_gap' }))
      .toBe('Fuel Efficiency is behind: drivers are missing sessions.')
    expect(problemSentence({ course_name: 'First Aid', risk_level: 'medium', shortfall_type: 'capacity_gap' }))
      .toBe('First Aid needs watching: there are not enough seats.')
    expect(problemSentence({ course_name: 'First Aid', risk_level: 'low', shortfall_type: 'capacity_gap' })).toBe('First Aid is back on track.')
  })
})

describe('nextStep and chanceNow', () => {
  it('names the one button', () => {
    expect(nextStep('plans_ready')).toBe('Choose an option')
    expect(nextStep('open')).toBe('Find options')
    expect(nextStep('approved')).toBe('See what changed')
  })
  it('uses the newest chance when it moved', () => {
    expect(chanceNow({ details: { p_hit: 0.08 } })).toBe(0.08)
    expect(chanceNow({ details: { p_hit: 0.08, latest: { risk_level: 'high', projected: 120, p_hit: 0.14, at: '' } } })).toBe(0.14)
    expect(chanceNow({ details: {} })).toBeNull()
  })
})
