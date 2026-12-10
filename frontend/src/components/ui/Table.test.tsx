// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Table, TBody, TD, TR } from './Table'

afterEach(cleanup)

describe('clickable table rows', () => {
  it('can be reached and opened with the keyboard', () => {
    const open = vi.fn()
    render(<Table><TBody><TR onClick={open}><TD>Ahmed Khan</TD></TR></TBody></Table>)
    const row = screen.getByText('Ahmed Khan').closest('tr')!
    expect(row.tabIndex).toBe(0)
    fireEvent.keyDown(row, { key: 'Enter' })
    fireEvent.keyDown(row, { key: ' ' })
    expect(open).toHaveBeenCalledTimes(2)
  })
})
