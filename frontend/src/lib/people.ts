/** The next free employee code after the highest one: "D0300" -> "D0301", keeping the prefix and padding. */
export function nextEmployeeCode(highest: string | undefined): string {
  if (!highest) return 'D0001'
  const m = highest.match(/^(.*?)(\d+)$/)
  if (!m) return `${highest}1`
  const [, prefix, digits] = m
  return prefix + String(Number(digits) + 1).padStart(digits.length, '0')
}

export interface DriverFormValues {
  employee_code: string
  name: string
  nationality: string
  hire_date: string
}

/** Plain messages for the fields that are not filled in right, keyed by field. Empty when the form can be saved. */
export function driverFormErrors(f: DriverFormValues, today?: string): Partial<Record<keyof DriverFormValues, string>> {
  const errors: Partial<Record<keyof DriverFormValues, string>> = {}
  if (!f.employee_code.trim()) errors.employee_code = 'Please enter an employee code.'
  else if (!/^[A-Za-z0-9-]+$/.test(f.employee_code.trim())) errors.employee_code = 'Use letters and numbers only, for example D0301.'
  if (!f.name.trim()) errors.name = 'Please enter the driver\'s full name.'
  else if (f.name.trim().split(/\s+/).length < 2) errors.name = 'Please enter a first and last name.'
  if (!f.hire_date) errors.hire_date = 'Please pick the hire date.'
  else if (today && f.hire_date > today) errors.hire_date = 'The hire date cannot be after today.'
  if (!f.nationality.trim()) errors.nationality = 'Please enter the nationality (for HR records only).'
  return errors
}
