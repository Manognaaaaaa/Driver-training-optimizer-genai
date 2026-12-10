// Schedule page filters from the link, and the "next session" hint for an empty week.

/** Session ids from the URL, or null when the filter is off. Bad parts are dropped; at most 200 ids. */
export function parseSessionIds(raw: string | null): number[] | null {
  if (!raw) return null
  const ids = [...new Set(raw.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0))]
  return ids.length ? ids.slice(0, 200) : null
}

/** The date the calendar should open on: the earliest session start, as "YYYY-MM-DD". */
export function firstDate(starts: string[]): string | null {
  if (starts.length === 0) return null
  return [...starts].sort()[0].slice(0, 10)
}

// ---- Schedule page link: ?course=2&depot=1&from=2026-06-01&sessions=3,10 ------------------------

export interface ScheduleParams {
  /** The chosen course chip, or null for every course. */
  courseId: number | null
  /** The chosen depot chip, or null for every depot. */
  depotId: number | null
  /** The week to open on, as "YYYY-MM-DD", or null for this week. */
  from: string | null
  /** Show only these sessions (from a chosen option's result), or null. */
  sessionIds: number[] | null
}

function positiveId(raw: string | null): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null
  const n = Number(raw.trim())
  return n > 0 ? n : null
}

/** A real calendar date "YYYY-MM-DD", or null. Rejects "2026-02-30" and other impossible dates. */
function isoDay(raw: string | null): string | null {
  const m = raw?.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? m[0] : null
}

/** Reads the Schedule page filters from its link. Anything malformed is ignored. */
export function parseScheduleParams(params: URLSearchParams): ScheduleParams {
  return {
    courseId: positiveId(params.get('course')),
    depotId: positiveId(params.get('depot')),
    from: isoDay(params.get('from')),
    sessionIds: parseSessionIds(params.get('sessions')),
  }
}

/** The CSS colour of a course accent class ("bg-course-3" to "var(--color-course-3)"), for FullCalendar's inline styles. */
export function accentColor(dotClass: string): string {
  return `var(--color-${dotClass.replace(/^bg-/, '')})`
}

/** The earliest session still going ahead that starts at or after `afterIso`, or null when there is none. */
export function nextSessionHint<T extends { start: string; status: string }>(sessions: T[], afterIso: string): T | null {
  let best: T | null = null
  for (const s of sessions) {
    if (s.status === 'cancelled' || s.start < afterIso) continue
    if (!best || s.start < best.start) best = s
  }
  return best
}

/** "YYYY-MM-DDT00:00:00" plus a number of days, for the 8-week look-ahead after the visible range. */
export function addDays(naiveIso: string, days: number): string {
  const [d, t = '00:00:00'] = naiveIso.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const next = new Date(Date.UTC(y, m - 1, day + days))
  return `${next.toISOString().slice(0, 10)}T${t}`
}
