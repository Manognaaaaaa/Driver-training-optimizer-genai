import { describe, expect, it } from 'vitest'
import { driverFormErrors, nextEmployeeCode } from './people'

describe('nextEmployeeCode', () => {
  it('adds one and keeps the prefix and padding', () => {
    expect(nextEmployeeCode('D0300')).toBe('D0301')
    expect(nextEmployeeCode('D0999')).toBe('D1000')
    expect(nextEmployeeCode(undefined)).toBe('D0001')
  })
})

describe('driverFormErrors', () => {
  const ok = { employee_code: 'D0301', name: 'Sara Ali', nationality: 'Emirati', hire_date: '2026-05-21' }
  it('is empty for a good form', () => expect(driverFormErrors(ok, '2026-05-21')).toEqual({}))
  it('says what to fix in plain words', () => {
    expect(driverFormErrors({ ...ok, name: 'Sara', employee_code: '', hire_date: '2026-06-01' }, '2026-05-21')).toEqual({
      employee_code: 'Please enter an employee code.',
      name: 'Please enter a first and last name.',
      hire_date: 'The hire date cannot be after today.',
    })
  })
})
