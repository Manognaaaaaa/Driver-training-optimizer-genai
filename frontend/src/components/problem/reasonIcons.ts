import { Armchair, CalendarX, Hourglass, TrendingDown, TrendingUp, Trophy, UserMinus, Users, type LucideIcon } from 'lucide-react'

/** One icon per reason code, for the "Why" bullets on the Problem page and the Course page. */
export const REASON_ICONS: Record<string, LucideIcon> = {
  seats_short: Armchair,
  low_fill: Armchair,
  low_show_up: UserMinus,
  pool_short: Users,
  pool_tight: Users,
  behind_pace: TrendingDown,
  ahead_of_pace: TrendingUp,
  achieved: Trophy,
  few_sessions: Hourglass,
}

/** The icon for a reason; a calendar for any code without its own. */
export function reasonIcon(code: string): LucideIcon {
  return REASON_ICONS[code] ?? CalendarX
}
