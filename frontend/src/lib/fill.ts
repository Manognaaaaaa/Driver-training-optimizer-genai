// Fill rate (booked / capacity) to a level and colour, for the calendar and fill bars.

export type FillLevel = 'low' | 'medium' | 'full' | 'cancelled'

export const LOW_BELOW = 0.5

export function fillLevel(rate: number, status: string): FillLevel {
  if (status === 'cancelled') return 'cancelled'
  if (rate >= 1) return 'full'
  if (rate >= LOW_BELOW) return 'medium'
  return 'low'
}

export const FILL_LABELS: Record<FillLevel, string> = {
  low: 'Under half full',
  medium: 'Half full or more',
  full: 'Full',
  cancelled: 'Cancelled',
}

// Hex colours for FullCalendar events, Tailwind classes for bars and the legend.
export const FILL_COLORS: Record<FillLevel, { bg: string; border: string; text: string; bar: string; dot: string }> = {
  low: { bg: '#fef3c7', border: '#f59e0b', text: '#78350f', bar: 'bg-amber-500', dot: 'bg-amber-400' },
  medium: { bg: '#e0e7ff', border: '#6366f1', text: '#312e81', bar: 'bg-indigo-600', dot: 'bg-indigo-500' },
  full: { bg: '#dcfce7', border: '#16a34a', text: '#14532d', bar: 'bg-green-600', dot: 'bg-green-600' },
  cancelled: { bg: '#f3f4f6', border: '#9ca3af', text: '#6b7280', bar: 'bg-gray-400', dot: 'bg-gray-400' },
}
