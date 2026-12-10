import { useEffect, useState, type ReactNode } from 'react'
import { Badge, Button, cn, EmptyState, type SortState } from '../../components/ui'
import { plainError } from '../../lib/plainErrors'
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
    /** True when a search or a chip narrows the list. */
    filtered: search.trim() !== '' || Object.entries(filters).some(([k, v]) => v !== undefined && v !== '' && initialFilters[k] !== v),
    /** Clear the search and the chips. */
    clear: () => {
      setSearch('')
      setFiltersState(initialFilters)
      setOffset(0)
    },
    params,
  }
}

/** Any refused change in a manager's words (see lib/plainErrors). */
export function errorText(err: unknown): string {
  return plainError(err)
}

/** Round initials for a person: "Ahmed Saleh" -> "AS". */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const parts = name.trim().split(/\s+/)
  const initials = ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
  return (
    <span className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-800 ring-1 ring-brand-200', className)} aria-hidden="true">
      {initials}
    </span>
  )
}

/** One row of filter chips. Pressing the chosen one again clears it. */
export function FilterChips<V extends string | number>({ label, options, value, onChange }: {
  label: string
  options: { value: V; label: string }[]
  value: V | undefined
  onChange: (v: V | undefined) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="mr-1 text-xs text-gray-600">{label}</span>
      {options.map((o) => {
        const on = value === o.value
        return (
          <button key={String(o.value)} type="button" aria-pressed={on} onClick={() => onChange(on ? undefined : o.value)}
            className={cn('rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset focus-visible:outline-2 focus-visible:outline-brand-600',
              on ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-gray-700 ring-gray-300 hover:bg-gray-50')}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

const SHIFT_PILL: Record<string, string> = {
  day: 'bg-amber-50 text-amber-800 ring-amber-200',
  night: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  rotating: 'bg-sky-50 text-sky-800 ring-sky-200',
}

export function ShiftPill({ shift }: { shift: string }) {
  return <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', SHIFT_PILL[shift] ?? 'bg-gray-50 text-gray-700 ring-gray-200')}>{SHIFT_LABELS[shift] ?? shift}</span>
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

/** An empty table: "No drivers match" with a Clear button when a search or chip is on, else the plain reason. */
export function NoMatches({ what, filtered, onClear, otherwise }: { what: string; filtered: boolean; onClear: () => void; otherwise: string }) {
  return filtered ? (
    <EmptyState className="py-8" title={`No ${what} match`} message="Try another search, or clear the search and the chips."
      action={<Button variant="secondary" size="sm" onClick={onClear}>Clear search and chips</Button>} />
  ) : (
    <EmptyState className="py-8" title={`No ${what} yet`} message={otherwise} />
  )
}
