import { NavLink, Outlet } from 'react-router-dom'
import { useHealth } from '../hooks/useHealth'
import { useLiveUpdates } from '../hooks/useLiveUpdates'
import { formatSimDate } from '../lib/format'
import { useLiveStatus } from '../lib/live'
import { useSimState } from '../lib/sim'
import { APP_ROUTES } from '../routes'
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
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-gray-200 bg-white">
      <div className="flex h-14 items-center border-b border-gray-200 px-4">
        <span className="text-sm font-semibold text-gray-900">Training Optimiser</span>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Main">
        {APP_ROUTES.filter((r) => !r.hidden).map(({ path, label }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            className={({ isActive }) =>
              cn(
                'block rounded-lg px-3 py-2 text-sm',
                isActive ? 'bg-indigo-50 font-medium text-indigo-700' : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900',
              )
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </aside>
  )
}

function TopBar() {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-gray-200 bg-white px-6">
      <span className="text-sm font-semibold text-gray-900">Training Optimiser</span>
      <div className="flex items-center gap-6">
        <SimDate />
        <LiveIndicator />
        <ApiStatus />
      </div>
    </header>
  )
}

function SimDate() {
  const { data } = useSimState()
  return (
    <span className="text-sm text-gray-500" data-testid="sim-date">
      Sim date: <span className="font-medium text-gray-800">{data ? formatSimDate(data.now) : 'not started'}</span>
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
