// The calendar's "only these sessions" filter (?sessions=3,10,12), used by the approval result banner.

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
