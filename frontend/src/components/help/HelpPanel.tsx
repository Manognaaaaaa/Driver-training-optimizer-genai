import { ArrowRight, CalendarCheck, Compass, ListOrdered, MousePointerClick, Sparkles, TrendingDown } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { setDemoBannerHidden } from '../../lib/demo'
import { GLOSSARY, W } from '../../lib/wording'
import { Button, Drawer } from '../ui'
import { useHelp } from './HelpContext'

const STEPS = [
  { icon: TrendingDown, text: 'The app spots a course falling behind' },
  { icon: Sparkles, text: 'The AI suggests options' },
  { icon: MousePointerClick, text: 'You choose one' },
  { icon: CalendarCheck, text: 'The schedule updates' },
]

/** The side panel behind the Help button: what the app is, how a problem gets fixed, and the key words. */
export function HelpPanel() {
  const { helpOpen, closeHelp, startTour } = useHelp()
  const navigate = useNavigate()
  const showDemoSteps = () => {
    setDemoBannerHidden(false)
    closeHelp()
    navigate('/')
  }
  return (
    <Drawer
      open={helpOpen}
      onClose={closeHelp}
      title={W.help}
      subtitle="A quick guide to this app"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={<ListOrdered className="h-4 w-4" />} onClick={showDemoSteps}>Show the demo steps</Button>
          <Button variant="primary" icon={<Compass className="h-4 w-4" />} onClick={startTour}>Show me around</Button>
        </div>
      }
    >
      <div className="space-y-8" data-testid="help-panel">
        <section className="space-y-2">
          <h3 className="text-section font-semibold text-gray-900">What is this app?</h3>
          <p className="text-body text-gray-700">
            It keeps track of how many drivers have finished each training course this year, compared with the target.
            When a course starts to fall behind, the AI suggests a few ways to catch up and the app checks each one against the booking rules.
            You choose the option you like, and the schedule and calendars update.
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="text-section font-semibold text-gray-900">How a problem gets fixed</h3>
          <ol className="grid grid-cols-2 gap-3" aria-label="How a problem gets fixed, in 4 steps">
            {STEPS.map(({ icon: Icon, text }, i) => (
              <li key={text} className="relative flex flex-col items-center gap-2 rounded-xl bg-brand-50 p-4 text-center">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white text-brand-700 shadow-card" aria-hidden="true">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="text-small font-semibold text-brand-800">{i + 1}. {text}</span>
                {i % 2 === 0 && (
                  <ArrowRight className="absolute -right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-400" aria-hidden="true" />
                )}
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-3">
          <h3 className="text-section font-semibold text-gray-900">Words you will see</h3>
          <dl className="divide-y divide-gray-100 rounded-xl ring-1 ring-gray-900/5">
            {GLOSSARY.map(({ term, meaning }) => (
              <div key={term} className="px-4 py-3">
                <dt className="text-body font-semibold text-gray-900">{term}</dt>
                <dd className="text-small text-gray-600">{meaning}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Drawer>
  )
}
