import { useEffect, useState, type ReactNode } from 'react'
import { Badge, type SortState } from '../../components/ui'
import { ApiError } from '../../lib/api'
import type { Params } from '../../lib/resources'

export const PAGE_SIZE = 20

export const SHIFT_LABELS: Record<string, string> = { day: 'Day', night: 'Night', rotating: 'Rotating' }

/** Search (debounced), sort, filters and page offset for one table. Any change goes back to page 1. */
export function useTableState(defaultSort: SortState, initialFilters: Params = {}) {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [sort, setSortState] = useState<SortState>(defaultSort)
  const [filters, setFiltersState] = useState<Params>(initialFilters)
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebounced(search.trim())
      setOffset(0)
    }, 250)
    return () => window.clearTimeout(t)
  }, [search])

  const params: Params = { search: debounced, sort: sort.sort, order: sort.order, limit: PAGE_SIZE, offset, ...filters }
  return {
    search,
    setSearch,
    sort,
    setSort: (s: SortState) => {
      setSortState(s)
      setOffset(0)
    },
    filters,
    setFilter: (key: string, value: string | number | boolean | undefined) => {
      setFiltersState((f) => ({ ...f, [key]: value }))
      setOffset(0)
    },
    offset,
    setOffset,
    params,
  }
}

export function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Something went wrong. Please try again.'
}

export function ActiveBadge({ active }: { active: boolean }) {
  return active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>
}

const STATUS_TONES: Record<string, 'neutral' | 'accent' | 'success' | 'warning' | 'danger'> = {
  scheduled: 'accent',
  completed: 'success',
  cancelled: 'neutral',
  booked: 'accent',
  attended: 'success',
  no_show: 'warning',
}

const STATUS_LABELS: Record<string, string> = { no_show: 'Missed' }

export function StatusBadge({ status }: { status: string }) {
  const label = STATUS_LABELS[status] ?? status.charAt(0).toUpperCase() + status.slice(1)
  return <Badge tone={STATUS_TONES[status] ?? 'neutral'}>{label}</Badge>
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
        {actions}
      </div>
      {children}
    </section>
  )
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-gray-500">{label}</dt>
          <dd className="text-sm text-gray-900">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Toolbar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Empty({ text }: { text: string }) {
  return <p className="text-sm text-gray-500">{text}</p>
}
