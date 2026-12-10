import { Link } from 'react-router-dom'
import { AllChecks, TileDetails } from '../components/howAiMade/CheckDetails'
import { ErrorState, LoadingState, TONE_CLASSES, cn } from '../components/ui'
import { useRaiMetrics, type RaiMetrics } from '../lib/responsibleAi'
import { buildScorecard, LIGHT_LABEL, LIGHT_TONE, type ScoreTile } from '../lib/scorecard'
import { W } from '../lib/wording'
import { PATHS } from '../routes'

/** The AI checks scorecard: seven traffic-light tiles in plain words, the rest folded away. */
export default function ResponsibleAiPage() {
  const q = useRaiMetrics()
  if (q.isPending) return <LoadingState message="Running the checks..." />
  if (q.isError) return <ErrorState title="Could not load the checks" message={q.error.message} onRetry={() => q.refetch()} />
  return <Scorecard data={q.data} />
}

function Scorecard({ data }: { data: RaiMetrics }) {
  const card = buildScorecard(data)
  return (
    <div className="space-y-6">
      <p className="text-lg font-semibold text-gray-900" data-testid="scorecard-summary">{card.summary}</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {card.tiles.map((t) => <Tile key={t.id} t={t} leaks={t.id === 'privacy' ? data.leakage.stored : undefined} />)}
      </div>
      <AllChecks metrics={card.others} />
      <p className="text-sm text-gray-500">
        Green means on target, amber close, red needs a look, grey no data yet. How much the AI is used is on the
        {' '}<Link className="text-brand-700 underline underline-offset-2 hover:text-brand-900" to={PATHS.aiUsage}>{W.aiUsage}</Link> page.
      </p>
    </div>
  )
}

function Tile({ t, leaks }: { t: ScoreTile; leaks?: RaiMetrics['leakage']['stored'] }) {
  const tone = TONE_CLASSES[LIGHT_TONE[t.light]]
  return (
    <article className="flex flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-sm" data-testid="score-tile" data-light={t.light}>
      <div className="flex items-start gap-3">
        <span
          role="img"
          aria-label={LIGHT_LABEL[t.light]}
          title={LIGHT_LABEL[t.light]}
          className={cn('mt-1 h-3.5 w-3.5 shrink-0 rounded-full ring-4', tone.solid, t.light === 'grey' ? 'ring-gray-100' : 'ring-white')}
        />
        <h3 className="text-body font-medium text-gray-900">{t.title}</h3>
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular-nums text-gray-900">{t.value}</span>
        <span className={cn('text-sm font-medium', tone.text)}>{LIGHT_LABEL[t.light]}</span>
      </div>
      <div className="text-xs text-gray-500">{t.target}</div>
      <p className="mt-2 text-sm text-gray-700">{t.meaning}</p>
      {(t.light === 'red' || t.light === 'amber') && (
        <p className="mt-2 text-sm text-gray-800">
          <span className="font-medium">What to do: </span>{t.nextStep}
          {t.link && <> <Link className="text-brand-700 underline underline-offset-2 hover:text-brand-900" to={t.link}>Take a look</Link></>}
        </p>
      )}
      <div className="mt-auto">
        <TileDetails metrics={t.metrics} leaks={leaks} />
      </div>
    </article>
  )
}
