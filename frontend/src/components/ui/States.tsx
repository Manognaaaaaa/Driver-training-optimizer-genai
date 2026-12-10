import { AlertTriangle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './Button'
import { cn } from './cn'
import { Skeleton } from './Skeleton'

/** A simple, friendly picture for empty places: an open tray with a small sparkle. */
function EmptyIllustration() {
  return (
    <svg viewBox="0 0 120 80" className="h-20 w-30" aria-hidden="true">
      <ellipse cx="60" cy="70" rx="44" ry="6" className="fill-gray-200/70" />
      <path d="M22 40 L34 18 H86 L98 40 V60 a6 6 0 0 1 -6 6 H28 a6 6 0 0 1 -6 -6 Z" className="fill-white stroke-gray-300" strokeWidth="2" />
      <path d="M22 40 H44 a16 10 0 0 0 32 0 H98" className="fill-brand-50 stroke-gray-300" strokeWidth="2" />
      <path d="M92 8 v8 M88 12 h8" className="stroke-brand-400" strokeWidth="2" strokeLinecap="round" />
      <circle cx="28" cy="12" r="2.5" className="fill-brand-200" />
    </svg>
  )
}

/**
 * Nothing to show yet: a picture or icon, one sentence and at most one action.
 * `icon` (a lucide-react element) replaces the default illustration.
 */
export function EmptyState({ title, message, action, icon, className }: {
  title: string
  message?: ReactNode
  action?: ReactNode
  icon?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-xl border border-dashed border-gray-300 bg-white/60 px-6 py-10 text-center', className)}>
      {icon ? (
        <span className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700 [&>svg]:h-6 [&>svg]:w-6" aria-hidden="true">
          {icon}
        </span>
      ) : (
        <div className="mb-3"><EmptyIllustration /></div>
      )}
      <p className="text-body font-medium text-gray-900">{title}</p>
      {message && <p className="mt-1 max-w-md text-sm text-gray-600">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

/** Loading: grey placeholder lines in the shape of content, with a small label for screen readers and sighted users. */
export function LoadingState({ message = 'Loading...', lines = 3 }: { message?: string; lines?: number }) {
  return (
    <div className="space-y-3 px-1 py-6" role="status" aria-live="polite">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-4', i === lines - 1 ? 'w-2/3' : 'w-full')} />
      ))}
      <p className="pt-1 text-xs text-gray-600">{message}</p>
    </div>
  )
}

export function ErrorState({ title = 'Something went wrong', message, onRetry }: { title?: string; message?: ReactNode; onRetry?: () => void }) {
  return (
    <div className="flex gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3" role="alert">
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
      <div>
        <p className="text-sm font-medium text-red-800">{title}</p>
        {message && <p className="mt-1 text-sm text-red-700">{message}</p>}
        {onRetry && (
          <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    </div>
  )
}
