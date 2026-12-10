import type { HTMLAttributes, KeyboardEvent, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from './cn'

/**
 * Plain tables: no zebra stripes, a light hover on rows, a header that stays in view while the table scrolls
 * (give `wrapperClassName` a height such as `max-h-96`), and right-aligned number columns (`numeric`).
 * For a table built from data, DataTable wraps these with an empty state and loading skeleton.
 */
export function Table({ className, wrapperClassName, ...rest }: HTMLAttributes<HTMLTableElement> & { wrapperClassName?: string }) {
  return (
    <div className={cn('overflow-auto rounded-xl bg-white ring-1 ring-gray-900/5', wrapperClassName)}>
      <table className={cn('min-w-full text-sm', className)} {...rest} />
    </div>
  )
}

export function THead(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className="sticky top-0 z-10 bg-gray-50/95 backdrop-blur" {...props} />
}

export function TBody(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className="divide-y divide-gray-100 border-t border-gray-100" {...props} />
}

/** A row with onClick is also reachable and usable by keyboard: Tab to it, Enter or Space opens it. */
export function TR({ className, onClick, onKeyDown, ...rest }: HTMLAttributes<HTMLTableRowElement>) {
  const keys = onClick
    ? {
        tabIndex: 0,
        onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
          onKeyDown?.(e)
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            e.currentTarget.click()
          }
        },
      }
    : { onKeyDown }
  return (
    <tr
      className={cn(
        'transition-colors hover:bg-brand-50/50',
        onClick && 'cursor-pointer focus-visible:bg-brand-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600',
        className,
      )}
      onClick={onClick}
      {...keys}
      {...rest}
    />
  )
}

/** numeric: right aligned, for columns of numbers (the header and every cell of the column). */
export function TH({ className, numeric, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <th scope="col" className={cn('px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-600', numeric && 'text-right', className)} {...rest} />
}

export function TD({ className, numeric, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td className={cn('px-4 py-3 text-gray-800', numeric && 'text-right tabular-nums', className)} {...rest} />
}
