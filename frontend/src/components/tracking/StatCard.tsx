import type { ReactNode } from 'react'
import { Card, CardBody, cn } from '../ui'

export function StatCard({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'danger' | 'warning' }) {
  return (
    <Card>
      <CardBody>
        <div className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</div>
        <div className={cn('mt-1 text-2xl font-semibold text-gray-900', tone === 'danger' && 'text-red-600', tone === 'warning' && 'text-amber-600')}>
          {value}
        </div>
        {hint && <div className="mt-1 text-sm text-gray-500">{hint}</div>}
      </CardBody>
    </Card>
  )
}
