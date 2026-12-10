// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ToastProvider } from '../components/ui'
import { Providers, fakeFetch } from '../test/fakeApi'
import DisruptionsPage from './DisruptionsPage'

afterEach(cleanup)

describe('Report a problem', () => {
  it('fills the box from an example chip', () => {
    fakeFetch({ '/api/disruptions': { items: [], total: 0, limit: 15, offset: 0 } })
    render(<Providers><ToastProvider><MemoryRouter><DisruptionsPage /></MemoryRouter></ToastProvider></Providers>)
    const box = screen.getByRole('textbox', { name: 'What happened?' }) as HTMLTextAreaElement
    const read = screen.getByRole('button', { name: 'Read my message' }) as HTMLButtonElement
    expect(read.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Room 2 at Al Quoz is closed on Thursday' }))
    expect(box.value).toBe('Room 2 at Al Quoz is closed on Thursday')
    expect(read.disabled).toBe(false)
    expect(screen.getByRole('tab', { name: 'Fill in a form instead' })).toBeTruthy()
  })
})
