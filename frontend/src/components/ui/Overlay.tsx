import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { Button } from './Button'
import { cn } from './cn'

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Keeps keyboard focus inside an open dialog: focus moves in when it opens (unless a field already took it),
 * Tab and Shift+Tab wrap around inside, and focus goes back to what opened it when it closes.
 */
function useFocusTrap(open: boolean, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = ref.current
    if (!open || !box) return
    const opener = document.activeElement as HTMLElement | null
    const items = () => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.getClientRects().length > 0 || e === document.activeElement)
    if (!box.contains(document.activeElement)) (items()[0] ?? box).focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const list = items()
      if (list.length === 0) { e.preventDefault(); return }
      const first = list[0], last = list[list.length - 1]
      const at = document.activeElement
      if (!box.contains(at)) { e.preventDefault(); first.focus() }
      else if (e.shiftKey && at === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener && opener.isConnected) opener.focus()
    }
  }, [open, ref])
}

/** Panel that slides in from the right, for viewing details. */
export function Drawer({ open, onClose, title, subtitle, children, actions }: {
  open: boolean
  onClose: () => void
  title: ReactNode
  subtitle?: ReactNode
  children: ReactNode
  actions?: ReactNode
}) {
  useEscape(open, onClose)
  const box = useRef<HTMLDivElement>(null)
  useFocusTrap(open, box)
  if (!open) return null
  return (
    <div ref={box} tabIndex={-1} className="fixed inset-0 z-40 flex justify-end outline-none" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="absolute inset-0 bg-gray-900/30 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <aside className="relative flex h-full w-full max-w-xl flex-col bg-white shadow-xl">
        <header className="flex items-start justify-between gap-4 border-b border-gray-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-gray-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-gray-500">{subtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close">
              Close
            </Button>
          </div>
        </header>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-4" tabIndex={0}>{children}</div>
      </aside>
    </div>
  )
}

/** Centred dialog, for forms. */
export function Modal({ open, onClose, title, children, footer, wide }: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  useEscape(open, onClose)
  const box = useRef<HTMLDivElement>(null)
  useFocusTrap(open, box)
  if (!open) return null
  return (
    <div ref={box} tabIndex={-1} className="fixed inset-0 z-50 flex items-center justify-center p-4 outline-none" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="absolute inset-0 bg-gray-900/40 backdrop-blur-[1px]" onClick={onClose} aria-hidden="true" />
      <div className={cn('relative w-full animate-fade-in rounded-xl bg-white shadow-xl', wide ? 'max-w-2xl' : 'max-w-lg')}>
        <header className="border-b border-gray-100 px-5 py-4">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        </header>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4" tabIndex={0}>{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-gray-100 bg-gray-50/60 px-5 py-3 rounded-b-xl">{footer}</footer>}
      </div>
    </div>
  )
}

export function ConfirmDialog({ open, title, message, confirmLabel, tone = 'danger', busy, onConfirm, onCancel }: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel: string
  tone?: 'danger' | 'primary'
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-gray-700">{message}</div>
    </Modal>
  )
}
