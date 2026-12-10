import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { markTourSeen, tourSeen } from '../../lib/tour'

interface HelpState {
  helpOpen: boolean
  openHelp: () => void
  closeHelp: () => void
  tourOpen: boolean
  startTour: () => void
  endTour: () => void
}

const HelpCtx = createContext<HelpState | null>(null)

/** Holds whether the help panel and the tour are open. The tour opens by itself on a first visit. */
export function HelpProvider({ children, autoTour = true }: { children: ReactNode; autoTour?: boolean }) {
  const [helpOpen, setHelpOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(() => autoTour && !tourSeen())
  const openHelp = useCallback(() => setHelpOpen(true), [])
  const closeHelp = useCallback(() => setHelpOpen(false), [])
  const startTour = useCallback(() => { setHelpOpen(false); setTourOpen(true) }, [])
  const endTour = useCallback(() => { markTourSeen(); setTourOpen(false) }, [])
  const value = useMemo(
    () => ({ helpOpen, openHelp, closeHelp, tourOpen, startTour, endTour }),
    [helpOpen, openHelp, closeHelp, tourOpen, startTour, endTour],
  )
  return <HelpCtx.Provider value={value}>{children}</HelpCtx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useHelp(): HelpState {
  const v = useContext(HelpCtx)
  if (!v) throw new Error('useHelp must be used inside HelpProvider')
  return v
}
