// What a successful action says, in one place so every toast reads the same way: what happened, then the result.

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "Option used. 4 sessions and 48 bookings added." */
export function optionUsedToast(r: { sessions_created?: number | null; bookings?: number | null; moves?: number | null }): string {
  const added = [r.sessions_created && plural(r.sessions_created, 'session'), r.bookings && plural(r.bookings, 'booking')].filter(Boolean).join(' and ')
  const moved = r.moves ? ` ${plural(r.moves, 'driver')} moved.` : ''
  return `Option used.${added ? ` ${added} added.` : ''}${moved}`
}

export const reportDiscardedToast = 'Report discarded. Nothing on the schedule changed.'

/** After the "Fill in a form instead" report is saved and read. */
export function reportSavedToast(items: number): string {
  return `Report saved with ${plural(items, 'item')}. Check it below, then confirm.`
}

export const demoReadyToast = 'The demo is ready: 1 January with fresh data.'
