import { describe, expect, it } from 'vitest'
import { ApiError } from './api'
import { plainError, shouldDeactivateInstead } from './plainErrors'

const e = (code: string, detail = 'Server text.') => new ApiError(409, detail, code)

describe('plainError', () => {
  it('turns refused changes into a manager sentence', () => {
    expect(plainError(e('trainer_busy', 'Priya Menon already teaches a session at Mon 25 May, 14:00.'))).toBe('This trainer is already teaching at that time.')
    expect(plainError(e('room_busy'))).toBe('This room is already in use at that time.')
    expect(plainError(e('off_grid_slot'))).toMatch(/Sunday to Thursday, starting at 09:00, 14:00 or 18:00/)
    expect(plainError(e('duplicate_code', 'Employee code D0001 is already in use.'))).toMatch(/already has this employee code/)
    expect(plainError(e('duplicate_code', 'Course code FA is already in use.'))).toMatch(/Another course/)
  })
  it('keeps the server sentence where it names who and when', () => {
    expect(plainError(e('driver_absent', 'Ravi Kumar is absent on Mon 25 May.'))).toBe('Ravi Kumar is absent on Mon 25 May. Pick another session.')
  })
  it('falls back to the server sentence in plain words, then to a generic one', () => {
    expect(plainError(e('something_new', 'This plan cannot be used.'))).toBe('This option cannot be used.')
    expect(plainError(new Error('boom'))).toBe('Something went wrong. Please try again.')
  })
  it('spots a delete that should be a deactivate', () => {
    expect(shouldDeactivateInstead(e('has_history'))).toBe(true)
    expect(shouldDeactivateInstead(e('room_busy'))).toBe(false)
  })
})
