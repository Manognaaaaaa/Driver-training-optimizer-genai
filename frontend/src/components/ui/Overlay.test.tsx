// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { ConfirmDialog } from './Overlay'

afterEach(cleanup)

function Page() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>Use this option</button>
      <button>Something behind</button>
      <ConfirmDialog open={open} title="Use this option?" message="Adds 4 sessions." confirmLabel="Yes, use it" tone="primary"
        onConfirm={() => setOpen(false)} onCancel={() => setOpen(false)} />
    </>
  )
}

describe('dialogs keep keyboard focus inside', () => {
  it('moves focus in, wraps Tab and Shift+Tab, and returns focus to the opener on close', () => {
    render(<Page />)
    const opener = screen.getByRole('button', { name: 'Use this option' })
    opener.focus()
    fireEvent.click(opener)
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)
    const confirm = screen.getByRole('button', { name: 'Yes, use it' })
    confirm.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Something behind' }))
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(confirm)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})
