import { CalendarDays, CircleHelp, GraduationCap, PanelLeftClose, PanelLeftOpen, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useHealth } from '../hooks/useHealth'
import { useLiveUpdates } from '../hooks/useLiveUpdates'
import { useAttention } from '../lib/attention'
import { formatSimDate } from '../lib/format'
import { useLiveStatus } from '../lib/live'
import { useSimState } from '../lib/sim'
import { W } from '../lib/wording'
import { APP_ROUTES, NAV_GROUP_ICONS, NAV_GROUPS, PATHS } from '../routes'
import { HelpProvider, useHelp } from './help/HelpContext'
import { HelpPanel } from './help/HelpPanel'
import { Tour } from './help/Tour'
import { cn } from './ui'

export function Layout() {
  useLiveUpdates()
  return (
    <HelpProvider>
      <Shell />
    </HelpProvider>
  )
}

/** The frame around every page: top bar, sidebar and the page itself. Exported without live updates for tests. */
export function Shell() {
  const [collapsed, toggle] = useSidebarCollapsed()
  return (
    <div className="flex h-full flex-col bg-canvas">
      {/* First stop for keyboard users: jumps past the top bar and menu straight to the page. */}
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-body focus:font-medium focus:text-brand-800 focus:shadow-lg">
        Skip to main content
      </a>
      <TopBar collapsed={collapsed} onToggle={toggle} />
      <OfflineBanner />
      <div className="flex min-h-0 flex-1">
        <Sidebar collapsed={collapsed} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto outline-none px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {/* Wide screens: keep lines a readable length instead of stretching across 1920 px. */}
          <div className="mx-auto w-full max-w-[1600px]">
            <Outlet />
          </div>
        </main>
      </div>
      <HelpPanel />
      <Tour />
    </div>
  )
}

const COLLAPSE_KEY = 'training-optimiser.sidebar'
const NARROW = '(max-width: 1279px)'

function narrowQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null
}

/** Icons only on narrower screens, unless the person chose otherwise (remembered). */
function useSidebarCollapsed(): [boolean, () => void] {
  const [narrow, setNarrow] = useState(() => narrowQuery()?.matches ?? false)
  const [choice, setChoice] = useState<string | null>(() => {
    try { return window.localStorage.getItem(COLLAPSE_KEY) } catch { return null }
  })
  useEffect(() => {
    const query = narrowQuery()
    if (!query) return
    const on = (e: MediaQueryListEvent) => setNarrow(e.matches)
    query.addEventListener?.('change', on)
    return () => query.removeEventListener?.('change', on)
  }, [])
  const collapsed = choice ? choice === 'collapsed' : narrow
  const toggle = () => {
    const next = collapsed ? 'expanded' : 'collapsed'
    try { window.localStorage.setItem(COLLAPSE_KEY, next) } catch { /* private mode: not remembered */ }
    setChoice(next)
  }
  return [collapsed, toggle]
}

function Sidebar({ collapsed }: { collapsed: boolean }) {
  const { counts } = useAttention()
  return (
    <aside
      className={cn('flex shrink-0 flex-col border-r border-gray-900/5 bg-white transition-[width] duration-200', collapsed ? 'w-16' : 'w-60')}
      data-collapsed={collapsed}
      data-testid="sidebar"
    >
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Main">
        {NAV_GROUPS.map((group) => {
          const GroupIcon = NAV_GROUP_ICONS[group]
          return (
            <div key={group} role="group" aria-label={group}>
              <h2 className={cn('flex items-center gap-2 px-3 pb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500', collapsed && 'sr-only')}>
                <GroupIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {group}
              </h2>
              <ul className={cn('space-y-0.5', collapsed && 'border-t border-gray-100 pt-2')}>
                {APP_ROUTES.filter((r) => r.group === group).map(({ path, label, count, icon: Icon, tour }) => {
                  const n = count ? counts[count === 'problems' ? 'alerts' : 'disruptions'] : 0
                  const what = count === 'problems' ? 'waiting for you' : 'waiting for a check'
                  return (
                    <li key={path}>
                      <NavLink
                        to={path}
                        end={path === PATHS.home}
                        data-tour={tour}
                        title={collapsed ? label : undefined}
                        aria-label={collapsed ? (n > 0 ? `${label}, ${n} ${what}` : label) : undefined}
                        className={({ isActive }) =>
                          cn(
                            'relative flex items-center gap-3 rounded-lg py-2 text-sm transition-colors',
                            collapsed ? 'justify-center px-0' : 'px-3',
                            isActive
                              ? 'bg-brand-50 font-semibold text-brand-800 before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-brand-600'
                              : 'font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900',
                          )
                        }
                      >
                        {({ isActive }) => (
                          <>
                            {Icon && <Icon className={cn('h-4.5 w-4.5 shrink-0', isActive ? 'text-brand-700' : 'text-gray-500')} aria-hidden="true" />}
                            {!collapsed && <span className="flex-1">{label}</span>}
                            {n > 0 && (
                              <span
                                className={cn(
                                  'rounded-full bg-brand-700 text-center text-xs font-semibold text-white',
                                  collapsed ? 'absolute right-0.5 top-0 min-w-4 px-1 leading-4' : 'min-w-5 px-1.5 leading-5',
                                )}
                                data-testid={`count-${count}`}
                              >
                                <span aria-hidden="true">{n}</span><span className="sr-only">{`, ${n} ${what}`}</span>
                              </span>
                            )}
                          </>
                        )}
                      </NavLink>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </nav>
    </aside>
  )
}

function TopBar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { openHelp } = useHelp()
  const toggleLabel = collapsed ? 'Show menu names' : 'Show menu icons only'
  return (
    <header className="flex h-16 shrink-0 items-center gap-2 border-b border-gray-900/5 bg-white/80 pl-3 pr-3 backdrop-blur sm:gap-3 sm:pr-6">
      <button
        type="button"
        onClick={onToggle}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900"
        aria-label={toggleLabel}
        aria-pressed={collapsed}
        title={toggleLabel}
        data-testid="sidebar-toggle"
      >
        {collapsed ? <PanelLeftOpen className="h-5 w-5" aria-hidden="true" /> : <PanelLeftClose className="h-5 w-5" aria-hidden="true" />}
      </button>
      <Link to={PATHS.home} className="flex items-center gap-3 rounded-lg pr-2">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-700 text-white shadow-sm" aria-hidden="true">
          <GraduationCap className="h-5 w-5" />
        </span>
        <span className="sr-only text-body font-semibold leading-tight text-gray-900 sm:not-sr-only">{W.appName}</span>
      </Link>
      <div className="ml-auto flex items-center gap-2 sm:gap-3">
        <DemoDate />
        <LiveDot />
        <button
          type="button"
          onClick={openHelp}
          className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900"
          data-testid="help-button"
        >
          <CircleHelp className="h-4.5 w-4.5 text-gray-500" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">{W.help}</span>
        </button>
      </div>
    </header>
  )
}

function DemoDate() {
  const { data } = useSimState()
  return (
    <Link
      to={PATHS.demo}
      className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-3 py-1.5 text-sm text-gray-600 hover:bg-brand-50 hover:text-brand-800"
      title={`Open ${W.demo}`}
      data-testid="sim-date"
    >
      <CalendarDays className="h-4 w-4 text-gray-500" aria-hidden="true" />
      <span className="sr-only sm:not-sr-only">{W.todayShort}: </span><span className="font-semibold text-gray-900">{data ? formatSimDate(data.now) : 'not started'}</span>
    </Link>
  )
}

/** A small dot: pulsing green when the page updates by itself. The details are in the tooltip. */
function LiveDot() {
  const live = useLiveStatus() === 'live'
  const { isSuccess } = useHealth()
  const text = live
    ? `The page updates by itself.${isSuccess ? ' Connected to the server.' : ''}`
    : 'Reconnecting. The page still refreshes when you do something.'
  return (
    <span className="relative inline-flex h-8 w-8 items-center justify-center" title={text} data-testid="live-status" data-live={live}>
      <span className="sr-only">{text}</span>
      {live && <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-ok opacity-60" aria-hidden="true" />}
      <span className={cn('relative h-2.5 w-2.5 rounded-full', live ? 'bg-ok' : 'bg-gray-300')} aria-hidden="true" />
    </span>
  )
}

/** Shown only when the server cannot be reached. */
function OfflineBanner() {
  const { isError } = useHealth()
  if (!isError) return null
  return (
    <div role="alert" className="flex items-center gap-2 bg-behind px-6 py-2 text-sm font-medium text-white" data-testid="api-status">
      <WifiOff className="h-4 w-4" aria-hidden="true" />
      Can&apos;t reach the server. Data may be out of date.
    </div>
  )
}
