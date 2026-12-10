import { describe, expect, it } from 'vitest'
import { problemIdFrom } from './prefetch'

describe('problemIdFrom', () => {
  it('reads the problem id from a Problem page link only', () => {
    expect(problemIdFrom('/action-needed/12')).toBe(12)
    expect(problemIdFrom('/action-needed/12?x=1')).toBe(12)
    expect(problemIdFrom('/action-needed')).toBeNull()
    expect(problemIdFrom('/report')).toBeNull()
  })
})
