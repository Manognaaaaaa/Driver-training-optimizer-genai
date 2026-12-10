// Activity history as a timeline: each entry is one plain sentence with who did it, grouped by demo day.
// Pure functions only; the page (pages/AuditLogPage.tsx) draws them.
import { daysBetween, optionText, reportText } from './activity'
import { entityLink, groupRuns, type AuditRow } from './audit'
import { formatDate, formatTime } from './format'
import { MAKING_STAGES } from './planner'
import { PROBLEM_STATUS, actionLabel, plain } from './wording'

// ---- who did it ---------------------------------------------------------------------------------

export type Who = 'you' | 'ai' | 'app' | 'clock'
export const WHO_ORDER: readonly Who[] = ['you', 'ai', 'app', 'clock']
export const WHO_LABEL: Record<Who, string> = { you: 'You', ai: 'The AI', app: 'The app', clock: 'Demo clock' }

/** Work the AI does, even when the server logs it as the app ("system"). */
export const AI_ACTIONS: ReadonlySet<string> = new Set([
  'strategies_generated', 'strategies_refined', 'plans_ranked', 'alert_explained', 'reminders_sent', 'planner_run_finished',
])

export function whoOf(r: Pick<AuditRow, 'actor' | 'action'>): Who {
  switch (r.actor) {
    case 'trainer': return 'you'
    case 'simulator': return 'clock'
    case 'agent': return 'ai'
    default: return AI_ACTIONS.has(r.action) ? 'ai' : 'app'
  }
}

/** The API's actor filter for a "who" chip, when one value covers it exactly. */
export function actorFilter(who: Who | null): string {
  if (who === 'you') return 'trainer'
  if (who === 'clock') return 'simulator'
  return ''
}

// ---- what kind of thing ---------------------------------------------------------------------------

export type Kind = 'problems' | 'schedule' | 'reminders' | 'demo'
export const KIND_ORDER: readonly Kind[] = ['problems', 'schedule', 'reminders', 'demo']
export const KIND_LABEL: Record<Kind, string> = {
  problems: 'Problems and options', schedule: 'Schedule', reminders: 'Reminders', demo: 'Demo',
}

export const KIND_ACTIONS: Record<Kind, ReadonlySet<string>> = {
  problems: new Set([
    'alert_opened', 'alert_updated', 'alert_status_changed', 'alert_explained',
    'strategies_generated', 'strategies_refined', 'plans_solved', 'plans_ranked',
    'planner_run_queued', 'planner_run_started', 'planner_run_finished', 'planner_run_failed',
    'plan_approved', 'plan_rejected', 'plans_rejected_all', 'plan_refused_stale',
    'disruption_reported', 'disruption_parsed', 'disruption_parse_failed', 'disruption_confirmed',
    'disruption_rejected', 'disruption_applied', 'reviewer_done', 'reviewer_outcome',
  ]),
  schedule: new Set([
    'session_created', 'session_updated', 'session_cancelled', 'session_completed',
    'enrollment_created', 'enrollment_cancelled', 'enrollment_moved', 'weekly_booking',
    'driver_absence', 'absence_created', 'absence_deleted', 'calendar_synced',
  ]),
  reminders: new Set(['reminders_sent']),
  demo: new Set(['advance', 'seed', 'reset']),
}

export function kindOf(action: string): Kind | null {
  return KIND_ORDER.find((k) => KIND_ACTIONS[k].has(action)) ?? null
}

/** Rows that match the chips (null = any). */
export function filterRows(rows: AuditRow[], who: Who | null, kind: Kind | null): AuditRow[] {
  return rows.filter((r) => (who === null || whoOf(r) === who) && (kind === null || KIND_ACTIONS[kind].has(r.action)))
}

// ---- sentences --------------------------------------------------------------------------------------

export type IconKind =
  | 'problem' | 'ideas' | 'options' | 'chosen' | 'report' | 'session' | 'finished' | 'booking'
  | 'away' | 'reminder' | 'clock' | 'calendar' | 'start' | 'other'

export const ACTION_ICON: Record<string, IconKind> = {
  alert_opened: 'problem', alert_updated: 'problem', alert_status_changed: 'problem', alert_explained: 'ideas',
  strategies_generated: 'ideas', strategies_refined: 'ideas', plans_solved: 'options', plans_ranked: 'options',
  planner_run_queued: 'options', planner_run_started: 'options', planner_run_finished: 'options', planner_run_failed: 'problem',
  plan_approved: 'chosen', plan_rejected: 'options', plans_rejected_all: 'options',
  disruption_applied: 'report', disruption_reported: 'report', disruption_parsed: 'report', disruption_confirmed: 'report',
  session_created: 'session', session_updated: 'session', session_cancelled: 'session', session_completed: 'finished',
  enrollment_created: 'booking', enrollment_cancelled: 'booking', enrollment_moved: 'booking', weekly_booking: 'booking',
  driver_absence: 'away', absence_created: 'away', absence_deleted: 'away',
  reminders_sent: 'reminder', advance: 'clock', seed: 'start', reset: 'start', calendar_synced: 'calendar',
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const status = (v: unknown) => PROBLEM_STATUS[str(v) as keyof typeof PROBLEM_STATUS] ?? (str(v) ? plain(str(v).replace(/_/g, ' ')) : 'unknown')

/** The course a problem row is about, if the caller knows it. */
function courseOf(r: AuditRow, courseByAlert: Map<number, string>): string | null {
  const id = r.entity_type === 'alert' ? r.entity_id : typeof r.details.alert_id === 'number' ? r.details.alert_id : null
  return id !== null ? courseByAlert.get(id) ?? null : null
}

/** One plain sentence for one activity row. */
export function sentence(r: AuditRow, courseByAlert: Map<number, string> = new Map()): string {
  const d = r.details
  const course = courseOf(r, courseByAlert)
  const forCourse = course ? ` for ${course}` : ''
  switch (r.action) {
    case 'driver_absence': {
      const days = num(d.days)
      return `A driver was marked away${days ? ` for ${count(days, 'day', 'days')}` : ''}${str(d.category) ? ` (${str(d.category).replace(/_/g, ' ')})` : ''}.`
    }
    case 'session_completed':
      return `A session took place: ${num(d.attended)} of ${count(num(d.booked), 'driver', 'drivers')} turned up.`
    case 'enrollment_created':
      return str(d.employee_code) ? `Driver ${str(d.employee_code)} was booked onto a session.` : 'A driver was booked onto a session.'
    case 'weekly_booking':
      return `${count(num(d.bookings), 'driver was', 'drivers were')} booked for the coming weeks.`
    case 'reminders_sent': {
      const n = num(d.treatment)
      return n > 0 ? `Reminders were sent to ${count(n, 'driver', 'drivers')} who might miss a session.` : 'No reminders were needed this week.'
    }
    case 'disruption_applied':
      return reportText(r)
    case 'plan_approved':
      return optionText(r, courseByAlert)
    case 'alert_opened': {
      const target = num(d.target)
      return `A new problem was found${forCourse}${target ? `: about ${Math.round(num(d.projected))} of ${target} drivers expected to finish by 31 Dec` : ''}.`
    }
    case 'alert_updated': {
      const p = Array.isArray(d.projected) ? d.projected.map(num) : []
      return p.length === 2
        ? `A problem${forCourse} changed: expected to finish went from ${Math.round(p[0])} to ${Math.round(p[1])}.`
        : `A problem${forCourse} changed.`
    }
    case 'alert_status_changed':
      return `A problem${forCourse} went from “${status(d.old)}” to “${status(d.new)}”.`
    case 'alert_explained':
      return str(d.source) === 'llm'
        ? `The AI wrote the message explaining a problem${forCourse}.`
        : `The standard message was used to explain a problem${forCourse}.`
    case 'advance': {
      const days = num(d.days)
      const sessions = num(d.sessions_completed)
      return `The demo date moved on ${count(days, 'day', 'days')}${sessions ? `: ${count(sessions, 'session', 'sessions')} took place` : ''}.`
    }
    case 'session_created':
      return str(d.source) === 'plan' ? 'A session was added by the option you chose.' : 'A new session was added.'
    case 'strategies_generated': {
      const ideas = num(d.specs)
      return str(d.source) === 'llm' || r.actor === 'agent'
        ? `The AI suggested ${count(ideas, 'idea', 'ideas')}, ${num(d.valid)} of them usable.`
        : `The app used its standard ${count(ideas, 'idea', 'ideas')} because the AI was not available.`
    }
    case 'plans_solved':
      return `The scheduler turned the ideas into ${count(num(d.plans), 'option', 'options')}; ${num(d.valid)} follow every booking rule.`
    case 'plans_ranked': {
      const picked = Array.isArray(d.picked) ? d.picked.length : 0
      return picked ? `The best ${count(picked, 'option was', 'options were')} picked to show you.` : 'No option was good enough to show you.'
    }
    case 'planner_run_queued':
      return `Asked for new options${forCourse}.`
    case 'planner_run_started':
      return `Started looking for options${forCourse}.`
    case 'planner_run_finished':
      return `Finished looking for options: ${count(num(d.valid_plans), 'workable option', 'workable options')} found.`
    case 'planner_run_failed':
      return 'Looking for options did not work this time.'
    case 'seed':
      return `The demo year was set up with ${count(num(d.sessions), 'session', 'sessions')} and ${count(num(d.bookings), 'booking', 'bookings')}.`
    case 'reset':
      return 'The demo started over from 1 January.'
    case 'calendar_synced': {
      const done = num(d.done)
      const failed = num(d.failed)
      const practice = num(d.dry_run)
      const parts: string[] = []
      if (done) parts.push(`${count(done, 'change', 'changes')} sent`)
      if (practice) parts.push(`${count(practice, 'change', 'changes')} logged in practice mode`)
      if (failed) parts.push(`${count(failed, 'change', 'changes')} could not be sent`)
      return `Google Calendar was updated${parts.length ? `: ${parts.join(', ')}` : ''}.`
    }
    default:
      return `${actionLabel(r.action)}.`
  }
}

/** One sentence for a run of the same row repeated (see groupRuns), such as "48 drivers booked". */
export function groupSentence(rows: AuditRow[], courseByAlert: Map<number, string> = new Map()): string {
  const n = rows.length
  const sum = (key: string) => rows.reduce((s, r) => s + num(r.details[key]), 0)
  switch (rows[0].action) {
    case 'enrollment_created': return `${n} drivers booked.`
    case 'enrollment_cancelled': return `${n} bookings cancelled.`
    case 'enrollment_moved': return `${n} bookings moved.`
    case 'session_completed': return `${n} sessions took place: ${sum('attended')} of ${count(sum('booked'), 'driver', 'drivers')} turned up.`
    case 'session_created': return `${n} sessions added.`
    case 'session_cancelled': return `${n} sessions cancelled.`
    case 'driver_absence': return `${n} drivers marked away.`
    case 'alert_updated': return `${n} problems changed.`
    case 'alert_opened': return `${n} new problems found.`
    default: return `${sentence(rows[0], courseByAlert).replace(/\.$/, '')} (${n} times).`
  }
}

// ---- days ------------------------------------------------------------------------------------------

/** "Today", "Yesterday" or "Mon 18 May", against the demo date. */
export function dayLabel(day: string, now: string): string {
  if (!day) return 'Date not known'
  const d = daysBetween(day, now)
  if (d === 0) return 'Today'
  if (d === 1) return 'Yesterday'
  return formatDate(day)
}

export interface TimelineEntry {
  key: string
  who: Who
  icon: IconKind
  text: string
  /** "09:00", or null when the entry has a date but no time of day. */
  time: string | null
  rows: AuditRow[]
  link: { to: string; label: string } | null
  /** The search for options to open in the drawer, for entries about one. */
  runId: number | null
}

export interface TimelineDay {
  day: string
  label: string
  entries: TimelineEntry[]
}

/** Rows (newest first) as days of plain sentences. Repeated rows collapse into one entry. */
export function toTimeline(rows: AuditRow[], now: string, courseByAlert: Map<number, string> = new Map()): TimelineDay[] {
  const days: TimelineDay[] = []
  const byDay = new Map<string, TimelineDay>()
  for (const item of groupRuns(rows)) {
    const group = item.kind === 'row' ? [item.row] : item.rows
    const r = group[0]
    const at = r.sim_time ?? ''
    const day = at.slice(0, 10)
    const hhmm = at ? formatTime(at) : ''
    const entry: TimelineEntry = {
      key: item.kind === 'row' ? `r${r.id}` : `g${item.key}`,
      who: whoOf(r),
      icon: ACTION_ICON[r.action] ?? 'other',
      text: group.length > 1 ? groupSentence(group, courseByAlert) : sentence(r, courseByAlert),
      time: hhmm && hhmm !== '00:00' ? hhmm : null,
      rows: group,
      link: entityLink(r),
      runId: r.entity_type === 'planner_run' && r.entity_id !== null ? r.entity_id : null,
    }
    // Rows come newest-first by real time, which is not always demo-date order (a reset, the starting data),
    // so one demo day can appear more than once: keep one group per day, newest day first.
    const existing = byDay.get(day)
    if (existing) existing.entries.push(entry)
    else {
      const d = { day, label: dayLabel(day, now), entries: [entry] }
      byDay.set(day, d)
      days.push(d)
    }
  }
  return days.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
}

// ---- the "How the AI made these" drawer -------------------------------------------------------------

export type StepIcon = 'problem' | 'read' | 'ideas' | 'build' | 'check' | 'pick' | 'message' | 'done' | 'choice'

/** Plain names for the steps of one search for options (the server's step keys). */
export const RUN_STEP: Record<string, { label: string; icon: StepIcon }> = {
  alert_opened: { label: 'Problem found', icon: 'problem' },
  digest: { label: MAKING_STAGES[0], icon: 'read' },
  round1: { label: MAKING_STAGES[1], icon: 'ideas' },
  solver: { label: `${MAKING_STAGES[2]} and ${MAKING_STAGES[3].toLowerCase()}`, icon: 'build' },
  reviewer: { label: 'A second AI looks over the options', icon: 'check' },
  round2: { label: 'AI improves its ideas', icon: 'ideas' },
  ranking: { label: MAKING_STAGES[4], icon: 'pick' },
  explainer: { label: 'Message written', icon: 'message' },
  outcome: { label: 'Result', icon: 'done' },
  decision: { label: 'Your choice', icon: 'choice' },
}

/** A step's server summary in plain words. */
export function stepSummary(summary: string): string {
  return plain(summary
    .replace(/\bstrategist\b/gi, 'AI')
    .replace(/\bPareto\b\s*/gi, '')
    .replace(/\bimpact digest\b/gi, 'summary')
    .replace(/\bids\b/gi, 'record numbers'))
}

export function stepLabel(key: string, fallback: string): string {
  return RUN_STEP[key]?.label ?? plain(fallback)
}
