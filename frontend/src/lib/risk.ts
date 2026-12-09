import type { BadgeTone } from '../components/ui'
import type { AlertStatus, RiskLevel, ShortfallType } from './tracking'

export const RISK_LABELS: Record<RiskLevel, string> = {
  high: 'High risk',
  medium: 'Medium risk',
  low: 'On track',
  achieved: 'Target met',
  insufficient_data: 'Too early to tell',
}

export const RISK_TONES: Record<RiskLevel, BadgeTone> = {
  high: 'danger',
  medium: 'warning',
  low: 'success',
  achieved: 'success',
  insufficient_data: 'neutral',
}

export const SHORTFALL_LABELS: Record<ShortfallType, string> = {
  capacity_gap: 'Not enough seats',
  attendance_gap: 'Low show-up',
  pool_gap: 'Not enough drivers left',
}

export const SHORTFALL_HELP: Record<ShortfallType, string> = {
  capacity_gap: 'Even if every driver turned up, the seats left in the year are fewer than the completions still needed.',
  attendance_gap: 'There are enough seats, but too many booked drivers miss their session.',
  pool_gap: 'Too few eligible drivers are left: more seats would not help, because almost every one of them must finish.',
}

export const ALERT_STATUS_LABELS: Record<AlertStatus, string> = {
  open: 'Open',
  planning: 'Planning',
  plans_ready: 'Plans ready',
  approved: 'Approved',
  rejected: 'Rejected',
  resolved: 'Resolved',
  no_valid_plans: 'No valid plans',
}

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

/** "Hit chance" wording for p_hit: "Very likely", "Unlikely" ... */
export function hitChance(p: number): string {
  if (p >= 0.95) return 'Very likely'
  if (p > 0.8) return 'Likely'
  if (p >= 0.5) return 'Uncertain'
  if (p >= 0.05) return 'Unlikely'
  return 'Very unlikely'
}
