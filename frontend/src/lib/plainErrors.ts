import { ApiError } from './api'
import { plain } from './wording'

/**
 * What a refused change means, in a manager's words. Keyed by the server's error code; the server's own sentence
 * (which often names the person and time) is used where it already reads well.
 */
const PLAIN: Record<string, string | ((serverText: string) => string)> = {
  trainer_busy: 'This trainer is already teaching at that time.',
  room_busy: 'This room is already in use at that time.',
  trainer_not_qualified: 'This trainer is not qualified to teach this course.',
  trainer_away: (t) => `${t} Pick another trainer or another day.`,
  room_closed: (t) => `${t} Pick another room or another day.`,
  trainer_weekly_limit: 'This trainer already has their maximum number of sessions that week.',
  trainer_inactive: 'This trainer is inactive. Make them active again first.',
  lead_time: 'Sessions must start at least 2 days from today, so drivers can be told in time.',
  off_grid_slot: 'Sessions run Sunday to Thursday, starting at 09:00, 14:00 or 18:00.',
  session_full: 'This session is full.',
  session_not_bookable: 'This session has already started or was cancelled, so it cannot be booked.',
  already_booked: (t) => t,
  already_completed: (t) => t,
  driver_absent: (t) => `${t} Pick another session.`,
  driver_busy_that_day: (t) => `${t} A driver can do one session a day.`,
  driver_inactive: (t) => `${t} Make them active again first.`,
  booking_locked: 'Only upcoming bookings can be cancelled.',
  has_future_bookings: (t) => t,
  has_history: (t) => t,
  // Shared by drivers (employee code) and courses (course code); the server says which.
  duplicate_code: (t) => (/employee/i.test(t)
    ? 'Another driver already has this employee code. Use the suggested one, or pick a different code.'
    : 'Another course already has this code. Pick a different code.'),
  duplicate_name: 'A room with this name already exists. Pick a different name.',
}

/** One plain sentence for any error from the server (or anything else that went wrong). */
export function plainError(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.'
  const entry = PLAIN[err.code]
  const server = plain(err.message)
  if (entry === undefined) return server || 'Something went wrong. Please try again.'
  return typeof entry === 'string' ? entry : entry(server)
}

/** True when a delete was refused because the record has history: offer "Deactivate" instead of an error. */
export function shouldDeactivateInstead(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'has_history' || err.code === 'has_future_bookings')
}
