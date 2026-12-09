import { describe, expect, it } from 'vitest'
import { changedKeys } from './changes'

const m = (o: Record<string, string>) => new Map(Object.entries(o))

describe('changedKeys', () => {
  it('flags changed and new rows, not the first load', () => {
    expect(changedKeys(null, m({ a: '1' })).size).toBe(0)
    expect([...changedKeys(m({ a: '1', b: '2' }), m({ a: '1', b: '3', c: '1' }))]).toEqual(['b', 'c'])
    expect(changedKeys(m({ a: '1' }), m({})).size).toBe(0)
  })
})
