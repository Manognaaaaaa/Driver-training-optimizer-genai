import { describe, expect, it } from 'vitest'
import { allCoursesRange, greeting, homeSummary, joinAnd } from './home'

const none = { decide: 0, check: 0, stuck: 0 }

describe('greeting', () => {
  it('follows the demo time of day', () => {
    expect(greeting('2026-05-21T09:00:00')).toBe('Good morning')
    expect(greeting('2026-05-21T14:00:00')).toBe('Good afternoon')
    expect(greeting('2026-05-21T19:30:00')).toBe('Good evening')
    expect(greeting('2026-05-21')).toBe('Good morning')
  })
})

describe('homeSummary', () => {
  it('says all is well when there are no problems', () => {
    expect(homeSummary(6, { low: 5, achieved: 1 }, none)).toBe('All 6 courses are on track. Nothing needs you right now.')
  })

  it('uses singular words for one problem', () => {
    expect(homeSummary(6, { high: 1, low: 5 }, { decide: 1, check: 0, stuck: 0 }))
      .toBe('1 of 6 courses is behind. 1 needs your decision.')
    expect(homeSummary(6, { medium: 1, low: 5 }, { decide: 0, check: 1, stuck: 0 }))
      .toBe('1 of 6 courses needs watching. 1 problem report needs a check.')
  })

  it('uses plural words and lists everything for many problems', () => {
    expect(homeSummary(6, { high: 2, medium: 1, low: 3 }, { decide: 2, check: 2, stuck: 1 }))
      .toBe('2 of 6 courses are behind and 1 to watch. 2 need your decision, 2 problem reports need a check and 1 has no workable option.')
  })

  it('can be behind with nothing to decide yet', () => {
    expect(homeSummary(6, { high: 1 }, none)).toBe('1 of 6 courses is behind. Nothing needs you right now.')
  })
})

describe('joinAnd', () => {
  it('joins with commas and a final "and"', () => {
    expect(joinAnd([])).toBe('')
    expect(joinAnd(['a'])).toBe('a')
    expect(joinAnd(['a', 'b'])).toBe('a and b')
    expect(joinAnd(['a', 'b', 'c'])).toBe('a, b and c')
  })
})

describe('allCoursesRange', () => {
  it('adds up every course', () => {
    expect(allCoursesRange([{ projected: 100, low: 90, high: 110 }, { projected: 50.5, low: 40, high: 60 }]))
      .toEqual({ projected: 150.5, low: 130, high: 170 })
    expect(allCoursesRange([])).toEqual({ projected: 0, low: 0, high: 0 })
  })
})
