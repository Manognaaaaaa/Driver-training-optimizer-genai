import { useEffect, useLayoutEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAlerts } from '../../lib/tracking'
import { TOUR_STEPS } from '../../lib/tour'
import { PATHS } from '../../routes'
import { Button } from '../ui'
import { useHelp } from './HelpContext'

type Box = { top: number; left: number; width: number; height: number }

const CARD_W = 320
const GAP = 12

/** Finds the element a step points at, waiting a little for pages that are still loading. */
function useTargetBox(target: string, active: boolean): Box | null {
  const [box, setBox] = useState<Box | null>(null)
  const { pathname } = useLocation()
  useLayoutEffect(() => {
    if (!active) return
    let tries = 0
    let timer: number | undefined
    const measure = () => {
      const el = document.querySelector(`[data-tour="${target}"]`)
      if (el) {
        el.scrollIntoView?.({ block: 'nearest' })
        const r = el.getBoundingClientRect()
        setBox({ top: r.top, left: r.left, width: r.width, height: r.height })
      } else {
        setBox(null)
        if (tries++ < 30) timer = window.setTimeout(measure, 100)
      }
    }
    measure()
    window.addEventListener('resize', measure)
    return () => { window.clearTimeout(timer); window.removeEventListener('resize', measure) }
  }, [target, active, pathname])
  return box
}

/** The first-visit tour: five short steps, each pointing at one part of the app. Skippable at any time. */
export function Tour() {
  const { tourOpen } = useHelp()
  return tourOpen ? <TourSteps /> : null
}

function TourSteps() {
  const { tourOpen, endTour } = useHelp()
  const [i, setI] = useState(0)
  const step = TOUR_STEPS[i]
  const navigate = useNavigate()
  const ready = useAlerts({ status: 'plans_ready', limit: 1 })
  const optionHref = ready.data?.items[0] ? PATHS.problem(ready.data.items[0].id) : null
  const box = useTargetBox(step.target, tourOpen)

  // The option step needs a problem with options on screen: open the most urgent one, if there is one.
  useEffect(() => {
    if (tourOpen && step.target === 'option' && optionHref) navigate(optionHref)
  }, [tourOpen, step.target, optionHref, navigate])

  useEffect(() => {
    if (!tourOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') endTour() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tourOpen, endTour])

  const last = i === TOUR_STEPS.length - 1
  const vw = typeof window === 'undefined' ? 1280 : window.innerWidth
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight
  let pos: { top: number; left: number }
  if (!box) pos = { top: vh / 2 - 90, left: vw / 2 - CARD_W / 2 }
  else if (box.left + box.width + GAP + CARD_W < vw && box.width < vw / 2) pos = { top: box.top, left: box.left + box.width + GAP }
  else pos = { top: Math.min(box.top + Math.min(box.height, 120) + GAP, vh - 200), left: Math.max(GAP, Math.min(box.left, vw - CARD_W - GAP)) }

  return (
    <div className="fixed inset-0 z-50" data-testid="tour">
      {box ? (
        <div
          className="pointer-events-none fixed rounded-xl ring-4 ring-brand-500 transition-all"
          style={{ top: box.top - 4, left: box.left - 4, width: box.width + 8, height: Math.min(box.height, vh) + 8, boxShadow: '0 0 0 9999px rgb(17 24 39 / 0.45)' }}
          aria-hidden="true"
        />
      ) : (
        <div className="fixed inset-0 bg-gray-900/45" aria-hidden="true" />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        className="fixed animate-fade-in rounded-xl bg-white p-5 shadow-xl ring-1 ring-gray-900/10"
        style={{ top: Math.max(GAP, pos.top), left: pos.left, width: CARD_W }}
      >
        <p className="text-small font-medium text-brand-700">Step {i + 1} of {TOUR_STEPS.length}</p>
        <h2 id="tour-title" className="mt-1 text-section font-semibold text-gray-900">{step.title}</h2>
        <p className="mt-2 text-body text-gray-700">{step.text}</p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={endTour}>Skip tour</Button>
          <div className="flex gap-2">
            {i > 0 && <Button variant="secondary" size="sm" onClick={() => setI(i - 1)}>Back</Button>}
            <Button variant="primary" size="sm" autoFocus onClick={() => (last ? endTour() : setI(i + 1))}>
              {last ? 'Done' : 'Next'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
