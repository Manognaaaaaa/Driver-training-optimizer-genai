import type { ReactNode } from 'react'
import { cn } from './cn'

/**
 * One meaning per colour, everywhere in the app:
 * - danger (red): wrong or at high risk (high risk, failed, did not show, breaks a rule)
 * - warning (amber): worth a look (medium risk, needs your check, numbers changed)
 * - success (green): done and fine (on track, target met, approved, applied, attended)
 * - accent (indigo): waiting for your decision (plans ready, ready to confirm)
 * - neutral (grey): a plain label or fact (who did it, source, type, group)
 */
export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-gray-100 text-gray-700 ring-gray-200',
  accent: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  success: 'bg-green-50 text-green-700 ring-green-200',
  warning: 'bg-amber-50 text-amber-800 ring-amber-200',
  danger: 'bg-red-50 text-red-700 ring-red-200',
}

export function Badge({ tone = 'neutral', children, className }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-medium ring-1 ring-inset', tones[tone], className)}>
      {children}
    </span>
  )
}
