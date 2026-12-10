import type { BadgeTone } from '../components/ui'
import type { AlertStatus, RiskLevel, ShortfallType } from './tracking'
import { PROBLEM_STATUS, RISK, SHORTFALL } from './wording'

export const RISK_LABELS: Record<RiskLevel, string> = RISK

export const RISK_TONES: Record<RiskLevel, BadgeTone> = {
  high: 'danger',
  medium: 'warning',
  low: 'success',
  achieved: 'success',
  insufficient_data: 'neutral',
}

export const SHORTFALL_LABELS = Object.fromEntries(Object.entries(SHORTFALL).map(([k, v]) => [k, v.label])) as Record<ShortfallType, string>

export const SHORTFALL_HELP = Object.fromEntries(Object.entries(SHORTFALL).map(([k, v]) => [k, v.help])) as Record<ShortfallType, string>

export const ALERT_STATUS_LABELS: Record<AlertStatus, string> = PROBLEM_STATUS

export const ALERT_STATUS_TONES: Record<AlertStatus, BadgeTone> = {
  open: 'warning',
  planning: 'neutral',
  plans_ready: 'accent',
  approved: 'success',
  rejected: 'neutral',
  resolved: 'success',
  no_valid_plans: 'danger',
}

/** Riskiest first, for sorting. */
export const RISK_ORDER: RiskLevel[] = ['high', 'medium', 'insufficient_data', 'low', 'achieved']

export function isAtRisk(level: RiskLevel): boolean {
  return level === 'high' || level === 'medium'
}

/** The chance to hit the target in words: "Very likely", "Unlikely" ... */
export function hitChance(p: number): string {
  if (p >= 0.95) return 'Very likely'
  if (p > 0.8) return 'Likely'
  if (p >= 0.5) return 'Uncertain'
  if (p >= 0.05) return 'Unlikely'
  return 'Very unlikely'
}
