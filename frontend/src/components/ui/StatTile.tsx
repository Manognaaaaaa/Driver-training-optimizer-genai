import type { ReactNode } from 'react'
import { cn } from './cn'
import { TONE_CLASSES, type StatusTone } from './status'
import { useCountUp } from './useCountUp'

/**
 * One big number with a label and a short comparison line ("of 260 needed", "up 12 this week").
 * The number counts up once when it first appears. `tone` colours the number and the icon.
 * `format` turns the number into text (for "43%" pass v => `${Math.round(v)}%`); the default rounds to a whole number.
 */
export function StatTile({ label, value, format = (v) => Math.round(v).toLocaleString('en-GB'), detail, icon, tone, className }: {
  label: string
  value: number
  format?: (v: number) => string
  detail?: ReactNode
  icon?: ReactNode
  tone?: StatusTone
  className?: string
}) {
  const shown = useCountUp(value)
  const t = tone ? TONE_CLASSES[tone] : null
  return (
    <div className={cn('animate-fade-in rounded-xl bg-white p-5 shadow-card ring-1 ring-gray-900/5', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-small font-medium text-gray-600">{label}</p>
        {icon && (
          <span
            className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg [&>svg]:h-5 [&>svg]:w-5', t ? cn(t.soft, t.text) : 'bg-brand-50 text-brand-700')}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
      </div>
      <p className={cn('mt-1 text-3xl font-semibold tabular-nums tracking-tight', t && tone !== 'done' ? t.text : 'text-gray-900')}>
        <span aria-hidden="true">{format(shown)}</span>
        <span className="sr-only">{format(value)}</span>
      </p>
      {detail && <p className="mt-1 text-small text-gray-600">{detail}</p>}
    </div>
  )
}
