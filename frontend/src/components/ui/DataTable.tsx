import type { ReactNode } from 'react'
import { SkeletonTable } from './Skeleton'
import { EmptyState } from './States'
import { Table, TBody, TD, TH, THead, TR } from './Table'

export interface Column<T> {
  /** Column title. Empty string for a column of buttons or links. */
  header: string
  cell: (row: T) => ReactNode
  /** Right aligned, tabular figures: for columns of numbers. */
  numeric?: boolean
  /** A Tailwind width class, e.g. "w-40". */
  width?: string
  className?: string
}

/**
 * A table built from data: sticky header, row hover, right-aligned numbers, a skeleton while loading,
 * and a friendly empty state when there are no rows. With onRowClick, rows open by click, Enter or Space,
 * and show a visible focus.
 */
export function DataTable<T>({ columns, rows, rowKey, onRowClick, rowLabel, loading, empty, caption, maxHeight, className }: {
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => string | number
  onRowClick?: (row: T) => void
  /** What a click on the row does, for screen readers ("Open First Aid"). */
  rowLabel?: (row: T) => string
  loading?: boolean
  empty?: { title: string; message?: ReactNode; action?: ReactNode; icon?: ReactNode }
  /** A short description of the table, read by screen readers. */
  caption?: string
  /** Scroll inside the table (header stays in view), e.g. "max-h-96". */
  maxHeight?: string
  className?: string
}) {
  if (loading && !rows) return <SkeletonTable columns={Math.min(columns.length, 6)} className={className} />
  if (!rows || rows.length === 0) {
    return <EmptyState title={empty?.title ?? 'Nothing here yet'} message={empty?.message} action={empty?.action} icon={empty?.icon} className={className} />
  }
  return (
    <div className={className}>
      <Table wrapperClassName={maxHeight}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <THead>
          <tr>
            {columns.map((c, i) => (
              <TH key={i} numeric={c.numeric} className={c.width}>{c.header}</TH>
            ))}
          </tr>
        </THead>
        <TBody>
          {rows.map((row) => (
            <TR key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} aria-label={rowLabel?.(row)}>
              {columns.map((c, i) => (
                <TD key={i} numeric={c.numeric} className={c.className}>{c.cell(row)}</TD>
              ))}
            </TR>
          ))}
        </TBody>
      </Table>
    </div>
  )
}
