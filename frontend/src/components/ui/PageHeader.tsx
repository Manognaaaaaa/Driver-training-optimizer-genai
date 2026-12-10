import { ArrowLeft, CircleHelp } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

/**
 * The one page header: optional back link, the title, one plain sentence saying what the page is for,
 * the page's main action on the right, and an optional help link.
 *
 * `action` is the page's one primary button. `actions` (older pages) is any set of buttons; both may be given.
 */
export function PageHeader({ title, description, action, actions, back, help }: {
  title: string
  description?: ReactNode
  action?: ReactNode
  actions?: ReactNode
  back?: { to: string; label: string }
  help?: { href: string; label?: string }
}) {
  const right = action || actions || help
  return (
    <div className="mb-8 animate-fade-in space-y-2">
      {back && (
        <Link
          to={back.to}
          className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-brand-700 hover:text-brand-800 hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-title text-gray-900">{title}</h1>
          {description && <p className="mt-1 max-w-3xl text-body text-gray-600">{description}</p>}
        </div>
        {right && (
          <div className="flex shrink-0 items-center gap-3">
            {help && (
              <a
                href={help.href}
                className="inline-flex items-center gap-1.5 rounded text-sm font-medium text-gray-600 hover:text-brand-700 underline underline-offset-2 hover:text-brand-900"
              >
                <CircleHelp className="h-4 w-4" aria-hidden="true" />
                {help.label ?? 'Help'}
              </a>
            )}
            {actions}
            {action}
          </div>
        )}
      </div>
    </div>
  )
}
