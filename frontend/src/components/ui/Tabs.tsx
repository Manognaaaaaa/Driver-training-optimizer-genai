import type { LucideIcon } from 'lucide-react'
import { cn } from './cn'

export function Tabs<T extends string>({ tabs, value, onChange }: {
  tabs: { id: T; label: string; icon?: LucideIcon }[]
  value: T
  onChange: (id: T) => void
}) {
  return (
    <div className="mb-4 border-b border-gray-200" role="tablist">
      <div className="-mb-px flex gap-6 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={value === t.id}
            onClick={() => onChange(t.id)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-1 pb-2.5 text-sm font-medium transition-colors',
              value === t.id ? 'border-brand-600 text-brand-800' : 'border-transparent text-gray-600 hover:border-gray-300 hover:text-gray-900',
            )}
          >
            {t.icon && <t.icon className="h-4 w-4" aria-hidden="true" />}
            {t.label}
          </button>
        ))}
      </div>
    </div>
  )
}
