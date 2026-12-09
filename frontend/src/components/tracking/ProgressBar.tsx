import { cn } from '../ui'

/** Completions against the target, with a tick where the target pace is today. */
export function ProgressBar({ attended, target, pace }: { attended: number; target: number; pace: number }) {
  const pct = (v: number) => `${Math.min(target ? (v / target) * 100 : 0, 100)}%`
  const behind = attended < pace * 0.95
  return (
    <div className="w-40">
      <div className="relative h-2 rounded-full bg-gray-100" role="img" aria-label={`${attended} of ${target}, pace ${Math.round(pace)}`}>
        <div className={cn('h-2 rounded-full', behind ? 'bg-amber-500' : 'bg-indigo-500')} style={{ width: pct(attended) }} />
        <div className="absolute -top-1 h-4 w-0.5 bg-gray-700" style={{ left: pct(pace) }} title={`Target pace: ${Math.round(pace)}`} />
      </div>
      <div className="mt-1 text-xs text-gray-500">
        {attended} of {target} <span className="text-gray-500">· pace {Math.round(pace)}</span>
      </div>
    </div>
  )
}
