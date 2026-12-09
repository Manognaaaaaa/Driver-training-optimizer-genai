import { Badge } from '../ui'
import { ALERT_STATUS_LABELS, ALERT_STATUS_TONES, RISK_LABELS, RISK_TONES, SHORTFALL_HELP, SHORTFALL_LABELS } from '../../lib/risk'
import type { AlertStatus, RiskLevel, ShortfallType } from '../../lib/tracking'

export function RiskBadge({ level }: { level: RiskLevel }) {
  return <Badge tone={RISK_TONES[level]}>{RISK_LABELS[level]}</Badge>
}

export function ShortfallLabel({ type }: { type: ShortfallType | null }) {
  if (!type) return <span className="text-gray-500">-</span>
  return (
    <span className="text-gray-700" title={SHORTFALL_HELP[type]}>
      {SHORTFALL_LABELS[type]}
    </span>
  )
}

export function AlertStatusBadge({ status }: { status: AlertStatus }) {
  return <Badge tone={ALERT_STATUS_TONES[status]}>{ALERT_STATUS_LABELS[status]}</Badge>
}
