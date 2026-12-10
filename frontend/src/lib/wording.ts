// Every user-facing term in one place, in plain English for a manager or trainer.
//
// Use these instead of writing the words by hand, so a term reads the same on every page.
// The plain-language test (src/guards/plainLanguage.test.ts) fails if a technical word reaches the screen,
// and it also checks that nothing in this file uses one.
//
// Keys on the left are the app's internal names (from the API); values on the right are what people read.

/** The main nouns and verbs. */
export const W = {
  appName: 'Training Optimiser',

  // A course that is falling behind its target and needs someone to act.
  problems: 'Action needed',
  problem: 'Problem',

  option: 'Option',
  options: 'Options',
  useOption: 'Use this option',
  notThisOne: 'Not this one',
  noneOfThese: 'None of these',
  makeOptions: 'Find new options',
  aiIdea: 'AI idea',
  aiIdeas: 'AI ideas',
  scheduler: 'scheduler',
  ruleCheck: 'rule check',

  booking: 'booking',
  bookings: 'bookings',
  book: 'book',

  report: 'Problem report',
  reports: 'Problem reports',
  reportAProblem: 'Report a problem',

  chance: 'Chance to hit target',
  expected: 'Expected by 31 Dec',
  extraLoad: 'extra load on drivers',
  fairShare: 'fair share',
  fairShareHint: '1.0 = fair',

  gotReminder: 'got a reminder',
  noReminder: 'no reminder (for comparison)',

  today: 'Today (demo date)',
  todayShort: 'Today (demo)',
  demoClock: 'demo clock',

  home: 'Home',
  schedule: 'Schedule',
  courses: 'Courses',
  people: 'People and rooms',
  reminders: 'Reminders',
  aiChecks: 'AI checks',
  activity: 'Activity history',
  aiUsage: 'AI usage',
  demo: 'Demo controls',
  help: 'Help',
} as const

/** Why a course is behind (the API's shortfall type). */
export const SHORTFALL: Record<'capacity_gap' | 'attendance_gap' | 'pool_gap', { label: string; help: string }> = {
  capacity_gap: {
    label: 'Not enough seats',
    help: 'Even if every driver turned up, the seats left this year are fewer than the completions still needed.',
  },
  attendance_gap: {
    label: 'Drivers missing sessions',
    help: 'There are enough seats, but too many booked drivers do not turn up.',
  },
  pool_gap: {
    label: 'Running out of drivers to train',
    help: 'Too few drivers are left who still need this course, so more seats would not help.',
  },
}

/** How a course is doing (the API's risk level). */
export const RISK: Record<'high' | 'medium' | 'low' | 'achieved' | 'insufficient_data', string> = {
  high: 'Behind',
  medium: 'Watch',
  low: 'On track',
  achieved: 'Target met',
  insufficient_data: 'Too early to tell',
}

/** Where a problem is in its life (the API's alert status). */
export const PROBLEM_STATUS: Record<'open' | 'planning' | 'plans_ready' | 'approved' | 'rejected' | 'resolved' | 'no_valid_plans', string> = {
  open: 'Needs options',
  planning: 'Finding options',
  plans_ready: 'Options ready',
  approved: 'Option in use',
  rejected: 'Options turned down',
  resolved: 'Solved',
  no_valid_plans: 'No workable option',
}

/** What happened to an option (the API's plan status). */
export const OPTION_STATUS: Record<string, string> = {
  proposed: 'offered',
  approved: 'in use',
  rejected: 'turned down',
  superseded: 'not chosen',
}

/** The 12 words a first-time user most needs, for the help panel. */
export const GLOSSARY: { term: string; meaning: string }[] = [
  { term: W.problems, meaning: 'Courses that are falling behind their yearly target and need you to choose a fix.' },
  { term: W.option, meaning: 'One way to fix a problem, such as adding sessions or booking more drivers. You choose one.' },
  { term: W.useOption, meaning: 'Applies that option to the schedule. Every change is checked against the booking rules first.' },
  { term: W.chance, meaning: 'How likely the course is to reach its yearly target by 31 Dec if nothing changes.' },
  { term: W.expected, meaning: 'How many drivers we expect to have finished the course by the end of the year.' },
  { term: 'Behind, Watch, On track', meaning: 'Behind: very unlikely to hit the target. Watch: could go either way. On track: likely to make it.' },
  { term: W.reportAProblem, meaning: 'Tell the app in your own words that a trainer is sick or a room is closed. Nothing changes until you confirm.' },
  { term: 'Booking', meaning: 'A driver’s place in a training session. A completion is a booking the driver turned up for.' },
  { term: 'Show-up', meaning: 'Out of every 100 drivers booked, how many came to their session.' },
  { term: W.aiIdea, meaning: 'A general approach the AI suggests, like “use evening slots”. The scheduler turns each idea into exact bookings.' },
  { term: 'Extra load on drivers', meaning: 'Changes an option asks of drivers, such as a moved booking or a session on a rest day.' },
  { term: 'Fair share', meaning: 'Whether one group of drivers carries more of the extra load than its share. 1.0 = fair.' },
]

/** Who did something, in the activity history. */
export const ACTOR: Record<string, string> = {
  agent: 'AI',
  system: 'App',
  trainer: 'You',
  simulator: 'Demo clock',
}

/** What happened, in the activity history (the API's action names). */
export const ACTION: Record<string, string> = {
  absence_created: 'Absence added',
  absence_deleted: 'Absence removed',
  advance: 'Demo clock moved on',
  alert_explained: 'Problem explained',
  alert_opened: 'Problem found',
  alert_status_changed: 'Problem status changed',
  alert_updated: 'Problem updated',
  calendar_synced: 'Calendar updated',
  course_created: 'Course added',
  course_deleted: 'Course removed',
  course_updated: 'Course changed',
  disruption_applied: 'Problem report applied',
  disruption_confirmed: 'Problem report confirmed',
  disruption_parse_failed: 'Problem report not understood',
  disruption_parsed: 'Problem report read',
  disruption_rejected: 'Problem report turned down',
  disruption_reported: 'Problem reported',
  driver_absence: 'Driver absence',
  driver_created: 'Driver added',
  driver_deleted: 'Driver removed',
  driver_updated: 'Driver changed',
  enrollment_cancelled: 'Booking cancelled',
  enrollment_created: 'Booking made',
  enrollment_moved: 'Booking moved',
  plan_approved: 'Option used',
  plan_refused_stale: 'Option out of date',
  plan_rejected: 'Option turned down',
  planner_run_failed: 'Finding options failed',
  planner_run_finished: 'Options found',
  planner_run_queued: 'Asked for options',
  planner_run_started: 'Finding options',
  plans_ranked: 'Options ranked',
  plans_rejected_all: 'All options turned down',
  plans_solved: 'Options worked out',
  reminders_sent: 'Reminders sent',
  reset: 'Demo restarted',
  reviewer_done: 'AI review done',
  reviewer_outcome: 'AI review result',
  room_created: 'Room added',
  room_deleted: 'Room removed',
  room_updated: 'Room changed',
  seed: 'Demo data created',
  session_cancelled: 'Session cancelled',
  session_completed: 'Session finished',
  session_created: 'Session added',
  session_updated: 'Session changed',
  strategies_generated: 'AI ideas suggested',
  strategies_refined: 'AI ideas improved',
  trainer_created: 'Trainer added',
  trainer_deleted: 'Trainer removed',
  trainer_updated: 'Trainer changed',
  weekly_booking: 'Weekly bookings made',
}

/** What it happened to, in the activity history (the API's entity types). Singular and plural. */
export const THING: Record<string, [string, string]> = {
  alert: ['Problem', 'problems'],
  calendar_outbox: ['Calendar update', 'calendar updates'],
  course: ['Course', 'courses'],
  disruption_event: ['Problem report', 'problem reports'],
  driver: ['Driver', 'drivers'],
  enrollment: ['Booking', 'bookings'],
  plan: ['Option', 'options'],
  planner_run: ['Search for options', 'searches for options'],
  reminder_batch: ['Reminders', 'reminder batches'],
  room: ['Room', 'rooms'],
  session: ['Session', 'sessions'],
  trainer: ['Trainer', 'trainers'],
}

/** The AI check groups and checks (the API's metric keys), in plain words. */
export const CHECK_GROUP: Record<string, string> = {
  fairness: 'Fair to every group of drivers',
  strategist: 'The AI’s ideas',
  solver: 'Every option follows the rules',
  parser: 'Reading problem reports',
  grounding: 'Messages stick to the facts',
  privacy: 'Personal details stay private',
  reliability: 'AI services working',
}

export const CHECK: Record<string, string> = {
  fairness_flags: 'Groups carrying more than their fair share',
  spec_validity: 'AI ideas the app could use',
  spec_duplicates: 'AI ideas that repeat another',
  refine_replacements: 'AI ideas replaced on the second try',
  solver_checker_disagreements: 'Options that broke a booking rule',
  parser_entity_accuracy: 'Reports matched to the right person or room (test set)',
  parser_wrong_auto_resolve: 'Reports matched to the wrong one without asking (test set)',
  parser_needs_confirmation: 'Reports where the app had to ask which one was meant',
  parser_rejections: 'Reports a trainer turned down',
  explainer_first_try: 'Problem messages correct first time',
  explainer_retry: 'Problem messages that needed a second try',
  explainer_template: 'Problem messages that used the standard wording',
  reminder_first_try: 'Reminders written by the AI and correct',
  reminder_template: 'Reminders that used the standard wording',
  prompt_leaks: 'Personal details sent to the AI',
  template_leaks: 'AI instructions that mention nationality or staff codes',
  llm_failure_rate: 'AI requests that failed',
  cache_hit_rate: 'AI answers reused from earlier',
  tokens_per_alert: 'AI text used per problem',
}

const humanize = (s: string) => {
  const t = s.replace(/_/g, ' ').trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/**
 * Last line of defence for text that comes from the API: rewrites the technical words that may appear in it.
 * Prefer the maps above; this only catches what they do not know yet.
 */
export function plain(text: string): string {
  const swaps: [RegExp, string][] = [
    [/\benrol(l)?ments\b/gi, 'bookings'],
    [/\benrol(l)?ment\b/gi, 'booking'],
    [/\bdisruption events?\b/gi, 'problem report'],
    [/\bdisruptions\b/gi, 'problem reports'],
    [/\bdisruption\b/gi, 'problem report'],
    [/\balerts\b/gi, 'problems'],
    [/\balert\b/gi, 'problem'],
    [/\bstrateg(y|ies)\b/gi, 'AI idea'],
    [/\bspecs?\b/gi, 'AI idea'],
    [/\bsolver\b/gi, 'scheduler'],
    [/\b(constraint )?checker\b/gi, 'rule check'],
    [/\bthe forecast is\b/gi, 'the expected total is'],
    [/\bis forecast to\b/gi, 'is expected to'],
    [/\bforecasts?\b/gi, 'expected total'],
    [/\bburden\b/gi, 'extra load'],
    [/\btokens?\b/gi, 'AI text'],
    [/\bLLM\b/g, 'AI'],
    [/\bsimulat(ed|ion|or)\b/gi, 'demo'],
    [/\bplans\b/gi, 'options'],
    [/\bplan\b/gi, 'option'],
    [/\bapproved\b/gi, 'chosen'],
    [/\brejected\b/gi, 'turned down'],
  ]
  return swaps.reduce((t, [re, to]) => t.replace(re, (m) => (m[0] === m[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to)), text)
}

export const actorLabel = (actor: string) => ACTOR[actor] ?? plain(humanize(actor))
export const actionLabel = (action: string) => ACTION[action] ?? plain(humanize(action))
export const thingLabel = (type: string, count = 1) => {
  const t = THING[type]
  if (!t) return plain(humanize(type))
  return count === 1 ? t[0] : t[1]
}
export const checkLabel = (key: string, fallback: string) => CHECK[key] ?? plain(fallback)
export const checkGroupLabel = (key: string, fallback: string) => CHECK_GROUP[key] ?? plain(fallback)
