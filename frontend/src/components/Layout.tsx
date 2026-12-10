import { CalendarClock, GraduationCap } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'
import { useHealth } from '../hooks/useHealth'
import { useLiveUpdates } from '../hooks/useLiveUpdates'
import { formatSimDate } from '../lib/format'
import { useLiveStatus } from '../lib/live'
import { useSimState } from '../lib/sim'
import { useAttention } from '../lib/attention'
import { APP_ROUTES, NAV_GROUPS } from '../routes'
import { cn } from './ui'

export function Layout() {
  useLiveUpdates()
  return (
    <div className="flex h-full bg-canvas">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex-1 overflow-y-auto px-8 py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function Sidebar() {
  const { counts } = useAttention()
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-gray-900/5 bg-white">
      <div className="flex h-16 items-center gap-3 px-5">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-700 text-white shadow-sm" aria-hidden="true">
          <GraduationCap className="h-5 w-5" />
        </span>
        <span className="text-body font-semibold leading-tight text-gray-900">Training Optimiser</span>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3" aria-label="Main">
        {NAV_GROUPS.map((group) => (
          <div key={group}>
            <h2 className="px-3 pb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">{group}</h2>
            <ul className="space-y-0.5">
              {APP_ROUTES.filter((r) => r.group === group).map(({ path, label, count, icon: Icon }) => {
                const n = count ? counts[count === 'problems' ? 'alerts' : 'disruptions'] : 0
                const what = count === 'problems' ? 'waiting for plans or a decision' : 'waiting for a check'
                return (
                  <li key={path}>
                    <NavLink
                      to={path}
                      end={path === '/'}
                      aria-label={n > 0 ? `${label}, ${n} ${what}` : undefined}
                      className={({ isActive }) =>
                        cn(
                          'relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
                          isActive
                            ? 'bg-brand-50 font-semibold text-brand-800 before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-brand-600'
                            : 'font-medium text-gray-700 hover:bg-gray-100 hover:text-gray-900',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {Icon && <Icon className={cn('h-4.5 w-4.5 shrink-0', isActive ? 'text-brand-700' : 'text-gray-500')} aria-hidden="true" />}
                          <span className="flex-1">{label}</span>
                          {n > 0 && (
                            <span className="min-w-5 rounded-full bg-brand-700 px-1.5 text-center text-xs font-semibold leading-5 text-white" aria-hidden="true">
                              {n}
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
        ))}
      </nav>
    </aside>
  )
}

function TopBar() {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-gray-900/5 bg-white/80 px-8 backdrop-blur">
      <SimDate />
      <div className="flex items-center gap-5">
        <LiveIndicator />
        <ApiStatus />
      </div>
    </header>
  )
}

function SimDate() {
  const { data } = useSimState()
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-gray-100 px-3 py-1.5 text-sm text-gray-600" data-testid="sim-date">
      <CalendarClock className="h-4 w-4 text-gray-500" aria-hidden="true" />
      Simulated date: <span className="font-semibold text-gray-900">{data ? formatSimDate(data.now) : 'not started'}</span>
    </span>
  )
}

function ApiStatus() {
  const { isSuccess, isPending } = useHealth()
  const label = isPending ? 'Checking API' : isSuccess ? 'API connected' : 'API offline'
  const color = isPending ? 'bg-gray-300' : isSuccess ? 'bg-ok' : 'bg-behind'
  return (
    <span className="flex items-center gap-2 text-sm text-gray-600" title={label} data-testid="api-status">
      <span className={cn('h-2.5 w-2.5 rounded-full', color)} aria-hidden="true" />
      {label}
    </span>
  )
}

function LiveIndicator() {
  const status = useLiveStatus()
  const live = status === 'live'
  const title = live
    ? 'Live: this page updates by itself when anything changes'
    : 'Reconnecting to live updates. Pages still refresh when you act.'
  return (
    <span className="flex items-center gap-2 text-sm text-gray-600" title={title} data-testid="live-status">
      <span className={cn('h-2.5 w-2.5 rounded-full', live ? 'animate-pulse bg-ok' : 'bg-gray-300')} aria-hidden="true" />
      {live ? 'Live' : 'Reconnecting'}
    </span>
  )
}
