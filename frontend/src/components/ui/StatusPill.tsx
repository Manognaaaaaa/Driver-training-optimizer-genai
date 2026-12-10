import { cn } from './cn'
import { STATUSES, TONE_CLASSES, type StatusKey } from './status'

/** One pill for every status in the app: fixed colour, icon and label (see status.ts). `label` overrides the text only. */
export function StatusPill({ status, label, size = 'md', className }: {
  status: StatusKey
  label?: string
  size?: 'sm' | 'md'
  className?: string
}) {
  const def = STATUSES[status]
  const Icon = def.icon
  return (
    <span
      data-status={status}
      data-tone={def.tone}
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium ring-1 ring-inset',
        size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-small',
        TONE_CLASSES[def.tone].pill,
        className,
      )}
    >
      <Icon className={size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'} aria-hidden="true" />
      {label ?? def.label}
    </span>
  )
}
