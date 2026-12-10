const numberFormat = new Intl.NumberFormat('en-GB')

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatNumber(value: number): string {
  return numberFormat.format(value)
}

export function formatMs(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${formatNumber(value)} ms`
}

/** "66%"; one decimal under 10% so small values don't round to nothing ("4.5%", but "5%" and "0%"). */
export function formatPercent(value: number): string {
  const pct = value * 100
  if (Math.abs(pct) < 10 && pct !== 0) {
    const one = Math.round(pct * 10) / 10
    return `${Number.isInteger(one) ? one : one.toFixed(1)}%`
  }
  return `${Math.round(pct)}%`
}

// The API sends naive local (Dubai) times like "2026-01-01T09:00:00". Read the parts directly
// so the browser's own time zone never shifts them.
function parts(iso: string) {
  const [d, t = '00:00'] = iso.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [hh, mm] = t.split(':')
  const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay()
  return { y, m, day, hh, mm, weekday }
}

/** "Thu 1 Jan 2026" */
export function formatSimDate(iso: string): string {
  const p = parts(iso)
  return `${WEEKDAYS[p.weekday]} ${p.day} ${MONTHS[p.m - 1]} ${p.y}`
}

/** "Sun 11 Jan, 09:00" */
export function formatDateTime(iso: string): string {
  const p = parts(iso)
  return `${WEEKDAYS[p.weekday]} ${p.day} ${MONTHS[p.m - 1]}, ${p.hh}:${p.mm}`
}

/** "Sun 11 Jan, 09:00", or just "Sun 11 Jan" at midnight: simulated events have a date but no time of day. */
export function formatWhen(iso: string): string {
  const p = parts(iso)
  return p.hh === '00' && p.mm === '00' ? formatDate(iso) : formatDateTime(iso)
}

/** "Sun 11 Jan" (accepts "2026-01-11" or a full date-time) */
export function formatDate(iso: string): string {
  const p = parts(iso)
  return `${WEEKDAYS[p.weekday]} ${p.day} ${MONTHS[p.m - 1]}`
}

/** Days from a to b, by calendar date (both naive local ISO strings). */
function dayDiff(a: string, b: string): number {
  const pa = parts(a)
  const pb = parts(b)
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.day) - Date.UTC(pa.y, pa.m - 1, pa.day)) / 86_400_000)
}

/** Recent activity against the demo clock: "today", "yesterday", "3 days ago", "tomorrow", "in 2 days", else "Sun 11 Jan". */
export function formatRelative(iso: string, now: string): string {
  const d = dayDiff(iso, now)
  if (d === 0) return 'today'
  if (d === 1) return 'yesterday'
  if (d === -1) return 'tomorrow'
  if (d > 1 && d < 7) return `${d} days ago`
  if (d < -1 && d > -7) return `in ${-d} days`
  return formatDate(iso)
}

/** "09:00" */
export function formatTime(iso: string): string {
  const p = parts(iso)
  return `${p.hh}:${p.mm}`
}

/** A date range for absences: "Sun 11 Jan" or "Sun 11 Jan to Tue 13 Jan" */
export function formatDateRange(start: string, end: string): string {
  return start === end ? formatDate(start) : `${formatDate(start)} to ${formatDate(end)}`
}

/** Naive local date-time for the API from a date ("2026-01-11") and an hour: "2026-01-11T09:00:00" */
export function toApiDateTime(date: string, hour: number): string {
  return `${date}T${String(hour).padStart(2, '0')}:00:00`
}
