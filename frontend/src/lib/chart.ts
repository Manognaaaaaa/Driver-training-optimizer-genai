import type { SeriesPoint } from './tracking'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "11 Jan" for chart axes. */
export function shortDate(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}

export interface ChartPoint {
  week_end: string
  actual: number | null
  pace: number
  forecast: number | null
  band: [number, number] | null
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86_400_000
}

/**
 * Chart rows with a forecast band that fans out from today's count to the year-end range.
 * The band starts at the last week that has an actual value, and grows in a straight line
 * to [low, high] on the last point (31 Dec).
 */
export function withForecast(
  series: SeriesPoint[],
  forecast?: { attended: number; projected: number; low: number; high: number; now: string },
): ChartPoint[] {
  const rows: ChartPoint[] = series.map((p) => ({ ...p, forecast: null, band: null }))
  if (!forecast || rows.length === 0) return rows
  let anchor = -1
  rows.forEach((p, i) => {
    if (p.actual !== null) anchor = i
  })
  const start = anchor >= 0 ? anchor : 0
  const t0 = dayNumber(forecast.now)
  const t1 = dayNumber(rows[rows.length - 1].week_end)
  for (let i = start; i < rows.length; i++) {
    const t = t1 > t0 ? Math.min(Math.max((dayNumber(rows[i].week_end) - t0) / (t1 - t0), 0), 1) : 1
    const at = (end: number) => Math.round((forecast.attended + t * (end - forecast.attended)) * 10) / 10
    rows[i].forecast = at(forecast.projected)
    rows[i].band = [at(forecast.low), at(forecast.high)]
  }
  return rows
}

/** The chart row for "today": the first week ending on or after the demo date (or the last week). Null if no rows. */
export function todayWeek(series: { week_end: string }[], now: string): string | null {
  if (series.length === 0) return null
  const day = now.slice(0, 10)
  return (series.find((p) => p.week_end.slice(0, 10) >= day) ?? series[series.length - 1]).week_end
}
