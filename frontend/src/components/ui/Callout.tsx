import { CircleCheck, Info, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from './cn'

type Tone = 'info' | 'success' | 'warning' | 'danger'

const TONES: Record<Tone, { box: string; icon: string; Icon: LucideIcon; role: 'status' | 'alert' }> = {
  info: { box: 'border-blue-200 bg-info-soft', icon: 'text-info', Icon: Info, role: 'status' },
  success: { box: 'border-emerald-200 bg-ok-soft', icon: 'text-ok', Icon: CircleCheck, role: 'status' },
  warning: { box: 'border-amber-200 bg-watch-soft', icon: 'text-amber-600', Icon: TriangleAlert, role: 'status' },
  danger: { box: 'border-red-200 bg-behind-soft', icon: 'text-behind', Icon: OctagonAlert, role: 'alert' },
}

/** A coloured box with an icon, a short title, one sentence and at most one action. */
export function Callout({ tone = 'info', title, children, action, className }: {
  tone?: Tone
  title: string
  children?: ReactNode
  action?: ReactNode
  className?: string
}) {
  const t = TONES[tone]
  return (
    <div className={cn('flex gap-3 rounded-xl border px-4 py-3.5', t.box, className)} role={t.role} data-tone={tone}>
      <t.Icon className={cn('mt-0.5 h-5 w-5 shrink-0', t.icon)} aria-hidden="true" />
      {/* On a narrow screen the action wraps under the text instead of squeezing it. */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-body font-medium text-gray-900">{title}</p>
          {children && <div className="mt-0.5 text-sm text-gray-700">{children}</div>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  )
}
