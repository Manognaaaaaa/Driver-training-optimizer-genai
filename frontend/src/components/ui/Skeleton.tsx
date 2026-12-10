import type { CSSProperties } from 'react'
import { cn } from './cn'

/** A grey placeholder block that gently pulses while content loads (it holds still for people who ask for reduced motion). */
export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div className={cn('animate-pulse rounded-md bg-gray-200/80', className)} style={style} aria-hidden="true" />
}

/** Placeholder in the shape of a card with a title and a few lines. */
export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div className={cn('rounded-xl bg-white p-5 shadow-card ring-1 ring-gray-900/5', className)} role="status" aria-label="Loading">
      <Skeleton className="h-5 w-1/3" />
      <Skeleton className="mt-4 h-8 w-1/4" />
      <Skeleton className="mt-4 h-3 w-full" />
      <Skeleton className="mt-2 h-3 w-5/6" />
    </div>
  )
}

/** Placeholder in the shape of a table: a header row and `rows` rows of `columns` cells. */
export function SkeletonTable({ rows = 5, columns = 4, className }: { rows?: number; columns?: number; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-xl bg-white ring-1 ring-gray-900/5', className)} role="status" aria-label="Loading">
      <div className="flex gap-4 bg-gray-50 px-4 py-3">
        {Array.from({ length: columns }, (_, c) => <Skeleton key={c} className="h-3 flex-1" />)}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex gap-4 border-t border-gray-100 px-4 py-3.5">
          {Array.from({ length: columns }, (_, c) => <Skeleton key={c} className={cn('h-3.5 flex-1', c === 0 && 'max-w-40')} />)}
        </div>
      ))}
    </div>
  )
}

/** Placeholder in the shape of a line chart: axis and rising bars. */
export function SkeletonChart({ className }: { className?: string }) {
  const heights = [30, 42, 38, 55, 50, 64, 60, 72, 70, 82]
  return (
    <div className={cn('flex h-56 items-end gap-2 rounded-xl bg-white p-5 ring-1 ring-gray-900/5', className)} role="status" aria-label="Loading">
      {heights.map((h, i) => <Skeleton key={i} className="flex-1 rounded-b-none" style={{ height: `${h}%` }} />)}
    </div>
  )
}
