// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../components/ui'
import { Providers } from '../../test/fakeApi'
import { DriversTab } from './DriversTab'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const driver = (id: number, code: string, name: string) => ({
  id, employee_code: code, name, nationality: 'Indian', shift: 'day', depot_id: 1, depot_name: 'Al Quoz', hire_date: '2024-02-01', is_active: true,
})
const page = <T,>(items: T[]) => ({ items, total: items.length, limit: 20, offset: 0 })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** A fake server: GETs from a list, POST /api/drivers answers with `onPost`. */
function server(onPost: (body: Record<string, unknown>) => Response) {
  const posts: Record<string, unknown>[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'POST' && url.includes('/api/drivers')) {
      const body = JSON.parse(String(init.body))
      posts.push(body)
      return onPost(body)
    }
    if (url.includes('/api/sim/state')) return json({ now: '2026-05-21T09:00:00', seeded: true })
    if (url.includes('/api/depots')) return json([{ id: 1, name: 'Al Quoz' }, { id: 2, name: 'Jebel Ali' }])
    if (url.includes('/api/drivers/301')) return json({ ...driver(301, 'D0301', 'Sara Ali'), note: null, upcoming: [], completed: [], absences: [] })
    if (url.includes('order=desc') && url.includes('limit=1')) return json(page([driver(300, 'D0300', 'Zaid Omar')]))
    if (url.includes('search=D0301')) return json(page([driver(301, 'D0301', 'Sara Ali')]))
    if (url.includes('search=zzz')) return json(page([]))
    if (url.includes('/api/drivers')) return json(page([driver(1, 'D0001', 'Ahmed Khan'), driver(2, 'D0002', 'Ravi Kumar')]))
    return json({ detail: 'not found', code: 'not_found' }, 404)
  }))
  render(<Providers><ToastProvider><MemoryRouter><DriversTab /></MemoryRouter></ToastProvider></Providers>)
  return posts
}

async function openForm() {
  await screen.findByText('Ahmed Khan')
  fireEvent.click(screen.getByRole('button', { name: 'Add driver' }))
  const dialog = await screen.findByRole('dialog')
  await waitFor(() => expect((within(dialog).getByLabelText(/Employee code/) as HTMLInputElement).value).toBe('D0301'))
  return dialog
}

describe('Add driver', () => {
  it('suggests the next code and today as the hire date, then shows the new driver', async () => {
    const posts = server((body) => json(driver(301, String(body.employee_code), String(body.name)), 201))
    const dialog = await openForm()
    expect(within(dialog).getByText('Suggested: D0301. Codes must be unique.')).toBeTruthy()
    expect((within(dialog).getByLabelText(/Hire date/) as HTMLInputElement).value).toBe('2026-05-21')
    fireEvent.change(within(dialog).getByLabelText(/Full name/), { target: { value: 'Sara Ali' } })
    fireEvent.change(within(dialog).getByLabelText(/Nationality/), { target: { value: 'Emirati' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ employee_code: 'D0301', name: 'Sara Ali', hire_date: '2026-05-21', nationality: 'Emirati' })
    // The table now shows only the new driver, and their profile opens.
    expect(((await screen.findByPlaceholderText('Search by name or employee code')) as HTMLInputElement).value).toBe('D0301')
    expect(await screen.findByTestId('courses-done')).toBeTruthy()
  })

  it('explains what to fix before sending anything', async () => {
    const posts = server(() => json({}, 201))
    const dialog = await openForm()
    fireEvent.change(within(dialog).getByLabelText(/Full name/), { target: { value: 'Sara' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Please enter a first and last name.')).toBeTruthy()
    expect(within(dialog).getByText('Please enter the nationality (for HR records only).')).toBeTruthy()
    expect(posts).toHaveLength(0)
  })

  it('shows a refused save in plain words', async () => {
    server(() => json({ detail: 'Employee code D0301 is already in use.', code: 'duplicate_code' }, 409))
    const dialog = await openForm()
    fireEvent.change(within(dialog).getByLabelText(/Full name/), { target: { value: 'Sara Ali' } })
    fireEvent.change(within(dialog).getByLabelText(/Nationality/), { target: { value: 'Emirati' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/Another driver already has this employee code/)).toBeTruthy()
  })
})

describe('An empty search', () => {
  it('says nothing matches and offers to clear the search', async () => {
    server(() => json({}, 201))
    await screen.findByText('Ahmed Khan')
    fireEvent.change(screen.getByPlaceholderText('Search by name or employee code'), { target: { value: 'zzz' } })
    expect(await screen.findByText('No drivers match')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search and chips' }))
    expect(await screen.findByText('Ahmed Khan')).toBeTruthy()
    expect((screen.getByPlaceholderText('Search by name or employee code') as HTMLInputElement).value).toBe('')
  })
})
