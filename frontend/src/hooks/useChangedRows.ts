import { useEffect, useRef, useState } from 'react'
import { changedKeys } from '../lib/changes'

const FLASH_MS = 2000

/**
 * Rows whose data changed since the last render of this list (for example after a live update), for 2 seconds.
 * `sig` turns a row into a string of the fields that matter; `key` names the row.
 */
export function useChangedRows<T>(rows: T[] | undefined, key: (r: T) => string | number, sig: (r: T) => string): Set<string> {
  const prev = useRef<Map<string, string> | null>(null)
  const [flash, setFlash] = useState<Set<string>>(new Set())
  const next = rows ? new Map(rows.map((r) => [String(key(r)), sig(r)])) : null
  const signature = next ? [...next].map(([k, v]) => `${k}=${v}`).join('|') : ''

  useEffect(() => {
    if (next === null) return
    const changed = changedKeys(prev.current, next)
    prev.current = next
    if (changed.size === 0) return
    setFlash(changed)
    const t = window.setTimeout(() => setFlash(new Set()), FLASH_MS)
    return () => window.clearTimeout(t)
  }, [signature])

  return flash
}

/** Classes for a table row: a soft yellow while it has just changed, fading back afterwards. */
export function flashClass(flash: Set<string>, key: string | number): string {
  return flash.has(String(key)) ? 'bg-amber-100 transition-colors duration-1000' : 'transition-colors duration-1000'
}
