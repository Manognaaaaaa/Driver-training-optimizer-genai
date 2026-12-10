import { cn } from './cn'

export function Tabs<T extends string>({ tabs, value, onChange }: {
  tabs: { id: T; label: string }[]
  value: T
  onChange: (id: T) => void
}) {
  return (
    <div className="mb-4 border-b border-gray-200" role="tablist">
      <div className="-mb-px flex gap-6">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={value === t.id}
            onClick={() => onChange(t.id)}
            className={cn(
              'border-b-2 px-1 pb-2.5 text-sm font-medium transition-colors',
              value === t.id ? 'border-brand-600 text-brand-800' : 'border-transparent text-gray-600 hover:border-gray-300 hover:text-gray-900',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  )
}
