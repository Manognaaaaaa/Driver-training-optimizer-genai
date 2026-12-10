import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { cn } from './cn'

/**
 * A small "?" next to a word that needs explaining. The plain explanation shows on hover, on keyboard focus and
 * on tap (for touch screens); Escape or a tap elsewhere closes it. `label` names what is explained, for screen readers.
 */
export function HelpTip({ children, label = 'What does this mean?', className }: {
  children: ReactNode
  label?: string
  className?: string
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setPinned(false) } }
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setPinned(false) }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown) }
  }, [open])

  return (
    <span
      ref={ref}
      className={cn('relative inline-flex align-middle', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => { if (!pinned) setOpen(false) }}
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => { setPinned(!pinned); setOpen(!pinned) }}
        onFocus={() => setOpen(true)}
        onBlur={() => { if (!pinned) setOpen(false) }}
        className="inline-flex h-4.5 w-4.5 items-center justify-center rounded-full bg-gray-200 text-xs font-semibold text-gray-700 hover:bg-brand-100 hover:text-brand-800"
      >
        ?
      </button>
      <span
        id={id}
        role="tooltip"
        className={cn(
          'absolute bottom-full left-1/2 z-30 mb-2 w-64 -translate-x-1/2 rounded-lg bg-gray-900 px-3 py-2 text-left text-small font-normal text-white shadow-lg',
          open ? 'block animate-fade-in' : 'hidden',
        )}
      >
        {children}
      </span>
    </span>
  )
}
