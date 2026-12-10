import { cn } from './cn'

export type ChanceBand = 'low' | 'mid' | 'high'

/** Below 50 % is red, 50 to 80 % amber, above 80 % green. Takes a 0 to 1 value, like the API. */
export function chanceBand(p: number): ChanceBand {
  if (p < 0.5) return 'low'
  if (p <= 0.8) return 'mid'
  return 'high'
}

export const BAND_CLASSES: Record<ChanceBand, { bar: string; text: string; label: string }> = {
  low: { bar: 'bg-behind', text: 'text-red-700', label: 'Unlikely' },
  mid: { bar: 'bg-amber-500', text: 'text-amber-800', label: 'Possible' },
  high: { bar: 'bg-ok', text: 'text-emerald-700', label: 'Likely' },
}

const pct = (p: number) => `${Math.round(Math.min(Math.max(p, 0), 1) * 100)}%`

/**
 * "Chance to hit the target" as a bar from 0 to 100 %. With `before`, a grey marker shows where it was and the
 * coloured bar where it would be after (for a plan). The colour follows the `after` value's band.
 */
export function ChanceMeter({ after, before, label = 'Chance to hit the target', className }: {
  after: number
  before?: number
  label?: string
  className?: string
}) {
  const band = chanceBand(after)
  const c = BAND_CLASSES[band]
  return (
    <div className={cn('space-y-1.5', className)} data-band={band}>
      <div className="flex items-baseline justify-between gap-3 text-small">
        <span className="text-gray-600">{label}</span>
        <span className="tabular-nums">
          {before !== undefined && (
            <>
              <span className="text-gray-500" data-testid="chance-before">{pct(before)}</span>
              <span className="mx-1 text-gray-400" aria-hidden="true">→</span>
            </>
          )}
          <span className={cn('font-semibold', c.text)} data-testid="chance-after">{pct(after)}</span>
        </span>
      </div>
      <div
        className="relative h-2.5 rounded-full bg-gray-100"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(after * 100)}
        aria-valuetext={before !== undefined ? `${pct(before)} now, ${pct(after)} after` : pct(after)}
      >
        <div className={cn('h-full rounded-full transition-[width] duration-700', c.bar)} style={{ width: pct(after) }} data-marker="after" />
        {before !== undefined && (
          <div
            className="absolute -top-1 h-4.5 w-1 -translate-x-1/2 rounded-full bg-gray-700 ring-2 ring-white"
            style={{ left: pct(before) }}
            data-marker="before"
            title={`Now: ${pct(before)}`}
          />
        )}
      </div>
    </div>
  )
}
