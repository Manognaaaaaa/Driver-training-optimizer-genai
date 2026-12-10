// The AI checks scorecard: seven plain-language tiles built from /api/responsible-ai/metrics.
import type { StatusTone } from '../components/ui/status'
import { formatTarget, formatValue, type Metric, type MetricStatus, type RaiMetrics } from './responsibleAi'

/** A traffic light: grey means there is no data yet. */
export type Light = 'green' | 'amber' | 'red' | 'grey'

export interface ScoreTile {
  id: string
  title: string
  /** One sentence on what the check means for a training manager. */
  meaning: string
  /** What to do when the light is amber or red. */
  nextStep: string
  light: Light
  value: string
  target: string
  /** The metrics behind the tile (two for the privacy tile). */
  metrics: Metric[]
  link: string | null
}

export interface Scorecard {
  tiles: ScoreTile[]
  /** Every metric that is not on a tile, for the "All checks" list. */
  others: Metric[]
  onTarget: number
  /** "6 of 7 checks on target." */
  summary: string
}

interface TileDef {
  id: string
  keys: string[]
  title: string
  meaning: string
  nextStep: string
  link?: string
  /** Show the opposite rate (a failure rate as a success rate), so the number matches the title. */
  invert?: boolean
}

export const TILE_DEFS: TileDef[] = [
  {
    id: 'rules', keys: ['solver_checker_disagreements'],
    title: 'The AI never books someone who breaks a rule',
    meaning: 'Every option is checked again against the booking rules before you see it.',
    nextStep: 'Options that broke a rule were held back. Tell the team so they can look at why.',
  },
  {
    id: 'privacy', keys: ['prompt_leaks', 'template_leaks'],
    title: 'Personal details never reach the AI',
    meaning: 'The AI only sees counts and names of courses, never staff codes or nationality.',
    nextStep: 'Something personal was sent to the AI. Tell the team straight away.',
  },
  {
    id: 'facts', keys: ['explainer_first_try'],
    title: 'AI messages match the app’s numbers',
    meaning: 'Each message about a problem is compared with the app’s own figures before it is shown.',
    nextStep: 'Messages that did not match were replaced with standard wording, so nothing wrong was shown.',
  },
  {
    id: 'reading', keys: ['parser_entity_accuracy'],
    title: 'Typed messages are understood correctly',
    meaning: 'When you type that a trainer is sick or a room is closed, the app finds the right person or room.',
    nextStep: 'Check typed reports before you confirm them, and name the trainer or room in full.',
  },
  {
    id: 'ideas', keys: ['spec_validity'],
    title: 'The AI’s ideas can be used',
    meaning: 'Most ideas the AI suggests are complete enough for the scheduler to turn into an option.',
    nextStep: 'Fewer ideas means fewer options to choose from. Built-in ideas fill the gap.',
  },
  {
    id: 'fairness', keys: ['fairness_flags'],
    title: 'Changes fall fairly on every group',
    meaning: 'No shift, depot or nationality carries much more of the changes than its share.',
    nextStep: 'Open the Fairness tab to see which group carries more.',
    link: '?tab=fairness',
  },
  {
    id: 'answers', keys: ['llm_failure_rate'], invert: true,
    title: 'The AI answers when asked',
    meaning: 'When the AI does not answer, the app falls back to built-in ideas and standard wording.',
    nextStep: 'The app still works, but with less tailored options and messages. Check the AI usage page.',
  },
]

const ORDER: MetricStatus[] = ['red', 'amber', 'green', 'no_data']

/** The worst status of several; "no data" only when none has data. */
export function worstStatus(statuses: MetricStatus[]): MetricStatus {
  return ORDER.find((s) => statuses.includes(s)) ?? 'no_data'
}

export function lightFor(status: MetricStatus): Light {
  return status === 'no_data' ? 'grey' : status
}

export const LIGHT_LABEL: Record<Light, string> = {
  green: 'On target', amber: 'Close to target', red: 'Needs a look', grey: 'No data yet',
}

export const LIGHT_TONE: Record<Light, StatusTone> = { green: 'ok', amber: 'watch', red: 'behind', grey: 'done' }

function flip(m: Metric): Metric {
  return { ...m, value: m.value === null ? null : 1 - m.value, target: 1 - m.target, direction: m.direction === 'max' ? 'min' : 'max' }
}

function tileFor(def: TileDef, raw: Metric[]): ScoreTile {
  // The light comes from the server's own status; only the number and target shown are flipped.
  const metrics = def.invert ? raw.map(flip) : raw
  const light = metrics.length ? lightFor(worstStatus(metrics.map((m) => m.status))) : 'grey'
  let value = '-'
  let target = metrics[0] ? formatTarget(metrics[0]) : ''
  if (metrics.length === 1) {
    value = formatValue(metrics[0])
  } else if (metrics.length > 1) {
    // Several counts (the privacy tile): add them up; the target is 0 for each, so 0 for the sum.
    const withData = metrics.filter((m) => m.value !== null)
    value = withData.length ? formatValue({ ...metrics[0], value: withData.reduce((n, m) => n + (m.value ?? 0), 0) }) : '-'
    target = formatTarget({ ...metrics[0], target: metrics.reduce((n, m) => n + m.target, 0) })
  }
  return {
    id: def.id, title: def.title, meaning: def.meaning, nextStep: def.nextStep, light, value, target, metrics: raw,
    link: def.link ?? raw.find((m) => m.link)?.link ?? null,
  }
}

export function buildScorecard(data: RaiMetrics): Scorecard {
  const all = data.groups.flatMap((g) => g.metrics)
  const byKey = new Map(all.map((m) => [m.key, m]))
  const used = new Set(TILE_DEFS.flatMap((d) => d.keys))
  const tiles = TILE_DEFS.map((d) => tileFor(d, d.keys.map((k) => byKey.get(k)).filter((m): m is Metric => !!m)))
  const onTarget = tiles.filter((t) => t.light === 'green').length
  const grey = tiles.filter((t) => t.light === 'grey').length
  const summary = `${onTarget} of ${tiles.length} checks on target.${grey ? ` ${grey} ${grey === 1 ? 'has' : 'have'} no data yet.` : ''}`
  return { tiles, others: all.filter((m) => !used.has(m.key)), onTarget, summary }
}
