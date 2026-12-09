import type { ReactNode } from 'react'
import { Button } from './Button'
import { cn } from './cn'

export interface SortState {
  sort: string
  order: 'asc' | 'desc'
}

export function Pagination({ total, limit, offset, onChange }: {
  total: number
  limit: number
  offset: number
  onChange: (offset: number) => void
}) {
  const from = total === 0 ? 0 : offset + 1
  const to = Math.min(offset + limit, total)
  if (offset === 0 && total <= limit) return null      // one page: nothing to page through
  return (
    <div className="flex items-center justify-between pt-3 text-sm text-gray-600">
      <span>
        {from}–{to} of {total}
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
          Previous
        </Button>
        <Button variant="secondary" size="sm" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>
          Next
        </Button>
      </div>
    </div>
  )
}

/** Table header cell that sorts by `field` when clicked. */
export function SortHeader({ field, sort, onSort, children, className }: {
  field: string
  sort: SortState
  onSort: (s: SortState) => void
  children: ReactNode
  className?: string
}) {
  const active = sort.sort === field
  const next: SortState = { sort: field, order: active && sort.order === 'asc' ? 'desc' : 'asc' }
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.order === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn('px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-500', className)}
    >
      <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-gray-800" onClick={() => onSort(next)}>
        {children}
        <span aria-hidden="true" className={cn(!active && 'opacity-0')}>
          {sort.order === 'asc' ? '▲' : '▼'}
        </span>
      </button>
    </th>
  )
}
