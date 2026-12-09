import { useEffect, useState } from 'react'
import { cn } from './cn'

/** "Updated just now", "Updated 3 min ago" (real time since the data was fetched). */
export function updatedText(at: number, now: number): string {
  if (!at) return ''
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 45) return 'Updated just now'
  const m = Math.round(s / 60)
  if (m < 60) return `Updated ${m} min ago`
  const h = Math.round(m / 60)
  return `Updated ${h} h ago`
}

export function UpdatedAt({ at, className }: { at: number; className?: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const t = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(t)
  }, [at])
  const text = updatedText(at, now)
  if (!text) return null
  return <span className={cn('text-xs text-gray-600', className)} aria-live="polite">{text}</span>
}
