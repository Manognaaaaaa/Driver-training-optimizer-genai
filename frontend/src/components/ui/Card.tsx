import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from './cn'

/** White card on the warm page background: rounded, soft shadow, a hairline ring instead of a hard border. */
export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-xl bg-white shadow-card ring-1 ring-gray-900/5', className)} {...rest} />
}

export function CardHeader({ title, description, actions, icon }: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  /** A lucide-react icon shown before the title. */
  icon?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b border-gray-100 px-5 py-4">
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700 [&>svg]:h-4.5 [&>svg]:w-4.5" aria-hidden="true">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h3 className="text-section text-gray-900">{title}</h3>
          {description && <p className="mt-0.5 text-small text-gray-600">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function CardBody({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  // cn does not merge conflicting classes, so a caller's own padding (p-0) replaces the default.
  const pad = className && /(^|\s)p-/.test(className) ? undefined : 'p-5'
  return <div className={cn(pad, className)} {...rest} />
}
