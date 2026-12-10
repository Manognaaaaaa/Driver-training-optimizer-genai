import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from './cn'

/**
 * One clear hierarchy, so a screen has one obvious next step:
 * - primary: filled teal. One per screen: the thing you most likely want to do.
 * - secondary: outline. Other real actions.
 * - ghost: text only. Small or optional actions (Cancel, Show more).
 * - danger: filled red. Actions that delete or undo something.
 */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md' | 'lg'

const variants: Record<Variant, string> = {
  primary: 'bg-brand-700 text-white shadow-sm hover:bg-brand-800 disabled:bg-gray-200 disabled:text-gray-600 disabled:shadow-none',
  secondary: 'border border-gray-300 bg-white text-gray-800 shadow-xs hover:border-gray-400 hover:bg-gray-50 disabled:bg-gray-50 disabled:text-gray-500',
  ghost: 'text-gray-700 hover:bg-gray-900/5 hover:text-gray-900 disabled:text-gray-500',
  danger: 'bg-red-600 text-white shadow-sm hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-600 disabled:shadow-none',
}

const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-sm',
  md: 'h-10 px-4 text-sm',
  lg: 'h-12 px-5 text-body',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  /** Shows a spinner and blocks clicks while an action runs. The label stays, so the button keeps its size. */
  loading?: boolean
  /** An icon before the label (a lucide-react element). Hidden while loading, where the spinner takes its place. */
  icon?: ReactNode
}

export function Button({ variant = 'primary', size = 'md', className, type = 'button', loading, disabled, icon, children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
        'disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        className,
      )}
      {...rest}
    >
      {loading ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />
      ) : (
        icon && <span className="-ml-0.5 inline-flex shrink-0 [&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{icon}</span>
      )}
      {children}
    </button>
  )
}
