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
    <div className="flex h-full">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex-1 overflow-y-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function Sidebar() {
  const { counts } = useAttention()
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-gray-200 bg-white">
      <div className="flex h-14 items-center border-b border-gray-200 px-4">
        <span className="text-sm font-semibold text-gray-900">Training Optimiser</span>
      </div>
      <nav className="flex-1 space-y-4 overflow-y-auto p-2" aria-label="Main">
        {NAV_GROUPS.map((group) => (
          <div key={group}>
            <h2 className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-600">{group}</h2>
            <ul className="space-y-0.5">
              {APP_ROUTES.filter((r) => r.group === group).map(({ path, label, count }) => {
                const n = count ? counts[count] : 0
                const what = count === 'alerts' ? 'waiting for plans or a decision' : 'waiting for a check'
                return (
                  <li key={path}>
                    <NavLink
                      to={path}
                      end={path === '/'}
                      aria-label={n > 0 ? `${label}, ${n} ${what}` : undefined}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center justify-between rounded-lg px-3 py-2 text-sm',
                          isActive ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900',
                        )
                      }
                    >
                      {label}
                      {n > 0 && (
                        <span className="min-w-5 rounded-full bg-indigo-600 px-1.5 text-center text-xs font-semibold leading-5 text-white" aria-hidden="true">
                          {n}
                        </span>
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
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 bg-white px-6">
      <SimDate />
      <div className="flex items-center gap-6">
        <LiveIndicator />
        <ApiStatus />
      </div>
    </header>
  )
}

function SimDate() {
  const { data } = useSimState()
  return (
    <span className="text-sm text-gray-600" data-testid="sim-date">
      Simulated date: <span className="font-medium text-gray-900">{data ? formatSimDate(data.now) : 'not started'}</span>
    </span>
  )
}

function ApiStatus() {
  const { isSuccess, isPending } = useHealth()
  const label = isPending ? 'Checking API' : isSuccess ? 'API connected' : 'API offline'
  const color = isPending ? 'bg-gray-300' : isSuccess ? 'bg-green-500' : 'bg-red-500'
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
      <span className={cn('h-2.5 w-2.5 rounded-full', live ? 'animate-pulse bg-green-500' : 'bg-gray-300')} aria-hidden="true" />
      {live ? 'Live' : 'Reconnecting'}
    </span>
  )
}
