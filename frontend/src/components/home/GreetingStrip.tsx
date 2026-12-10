import { formatSimDate } from '../../lib/format'
import { greeting, homeSummary, type WaitingCounts } from '../../lib/home'
import type { Summary } from '../../lib/tracking'
import { DemoBanner } from './DemoBanner'

/** The top of Home: a greeting, the demo date and one sentence that says whether we are OK and what to do. */
export function GreetingStrip({ summary, waiting, waitingKnown }: { summary: Summary; waiting: WaitingCounts; waitingKnown: boolean }) {
  return (
    <section aria-labelledby="home-greeting" className="space-y-3">
      <div>
        <p className="text-small text-gray-600">Today (demo): {formatSimDate(summary.now)}</p>
        <h1 id="home-greeting" className="text-2xl font-semibold text-gray-900">{greeting(summary.now)}</h1>
        <p className="mt-1 text-body text-gray-800" data-testid="home-summary" aria-live="polite">
          {waitingKnown ? homeSummary(summary.courses, summary.by_risk, waiting) : 'Checking what needs you...'}
        </p>
      </div>
      <DemoBanner simNow={summary.now} />
    </section>
  )
}
