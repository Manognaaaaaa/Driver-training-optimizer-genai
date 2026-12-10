import type { CSSProperties } from 'react'
import { cn } from './cn'
import type { StatusTone } from './status'

const STROKE: Record<StatusTone, string> = {
  ok: 'stroke-ok',
  watch: 'stroke-amber-500',
  behind: 'stroke-behind',
  action: 'stroke-brand-600',
  info: 'stroke-info',
  done: 'stroke-gray-400',
}

/**
 * "Completed vs target" as a ring that fills once, with the percentage in the middle and an optional caption
 * ("60 of 260"). The ring is capped at 100 %; the number in the middle is not.
 */
export function ProgressRing({ value, target, tone = 'action', size = 96, caption, className }: {
  value: number
  target: number
  tone?: StatusTone
  size?: number
  caption?: string
  className?: string
}) {
  const share = target > 0 ? value / target : 0
  const stroke = Math.max(6, Math.round(size / 11))
  const r = (size - stroke) / 2
  const length = 2 * Math.PI * r
  const offset = length * (1 - Math.min(Math.max(share, 0), 1))
  const pct = Math.round(share * 100)
  return (
    <div className={cn('inline-flex flex-col items-center gap-1', className)}>
      <div
        className="relative"
        style={{ width: size, height: size }}
        role="progressbar"
        aria-label="Done so far"
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={value}
        aria-valuetext={`${value} of ${target}, ${pct}%`}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-gray-100" />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={length}
            strokeDashoffset={offset}
            className={cn('animate-ring-fill', STROKE[tone])}
            style={{ '--ring-length': length } as CSSProperties}
          />
        </svg>
        <span className={cn('absolute inset-0 flex items-center justify-center font-semibold tabular-nums', size >= 80 ? 'text-xl' : 'text-sm', 'text-gray-900')}>
          {pct}%
        </span>
      </div>
      {caption && <span className="text-small tabular-nums text-gray-600">{caption}</span>}
    </div>
  )
}
