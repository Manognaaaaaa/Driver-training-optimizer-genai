import type { HTMLAttributes, KeyboardEvent, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from './cn'

export function Table({ className, ...rest }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
      <table className={cn('min-w-full divide-y divide-gray-200 text-sm', className)} {...rest} />
    </div>
  )
}

export function THead(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className="bg-gray-50" {...props} />
}

export function TBody(props: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className="divide-y divide-gray-100" {...props} />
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
      className={cn('hover:bg-gray-50', onClick && 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600', className)}
      onClick={onClick}
      {...keys}
      {...rest}
    />
  )
}

export function TH({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn('px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-500', className)} {...rest} />
}

export function TD({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-4 py-2 text-gray-800', className)} {...rest} />
}
