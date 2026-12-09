// Which rows changed between two versions of a list, so the table can flash them after a live update.

/** Keys whose signature differs from before, plus new keys. Nothing on the first load (prev is null). */
export function changedKeys(prev: Map<string, string> | null, next: Map<string, string>): Set<string> {
  const out = new Set<string>()
  if (prev === null) return out
  for (const [k, sig] of next) if (prev.get(k) !== sig) out.add(k)
  return out
}
