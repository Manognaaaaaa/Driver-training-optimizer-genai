import { FILL_COLORS, fillLevel } from '../../lib/fill'
import { cn } from './cn'

export function FillBar({ booked, capacity, status, className }: { booked: number; capacity: number; status: string; className?: string }) {
  const rate = capacity ? booked / capacity : 0
  const level = fillLevel(rate, status)
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <div
        className="h-2.5 flex-1 rounded-full bg-gray-100"
        role="progressbar"
        aria-label="Seats filled"
        aria-valuenow={booked}
        aria-valuemin={0}
        aria-valuemax={capacity}
      >
        <div className={cn('h-full rounded-full', FILL_COLORS[level].bar)} style={{ width: `${Math.min(rate, 1) * 100}%` }} />
      </div>
      <span className="text-xs tabular-nums text-gray-600">
        {booked} / {capacity}
      </span>
    </div>
  )
}
