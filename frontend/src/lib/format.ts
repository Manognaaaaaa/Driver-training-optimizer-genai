const numberFormat = new Intl.NumberFormat('en-GB')

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatNumber(value: number): string {
  return numberFormat.format(value)
}

export function formatMs(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${formatNumber(value)} ms`
}

export function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`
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
