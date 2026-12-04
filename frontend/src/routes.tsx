import type { ComponentType } from 'react'
import AlertsPage from './pages/AlertsPage'
import AuditLogPage from './pages/AuditLogPage'
import CalendarPage from './pages/CalendarPage'
import CoursesPage from './pages/CoursesPage'
import DashboardPage from './pages/DashboardPage'
import DisruptionsPage from './pages/DisruptionsPage'
import FairnessPage from './pages/FairnessPage'
import LlmUsagePage from './pages/LlmUsagePage'
import MasterDataPage from './pages/MasterDataPage'
import RemindersPage from './pages/RemindersPage'
import SimulationPage from './pages/SimulationPage'

export interface AppRoute {
  path: string
  label: string
  Component: ComponentType
}

// Order here is the order in the sidebar.
export const APP_ROUTES: AppRoute[] = [
  { path: '/', label: 'Dashboard', Component: DashboardPage },
  { path: '/courses', label: 'Courses', Component: CoursesPage },
  { path: '/master-data', label: 'Master data', Component: MasterDataPage },
  { path: '/calendar', label: 'Calendar', Component: CalendarPage },
  { path: '/alerts', label: 'Alerts', Component: AlertsPage },
  { path: '/disruptions', label: 'Disruptions', Component: DisruptionsPage },
  { path: '/reminders', label: 'Reminders', Component: RemindersPage },
  { path: '/fairness', label: 'Fairness', Component: FairnessPage },
  { path: '/audit-log', label: 'Audit log', Component: AuditLogPage },
  { path: '/llm-usage', label: 'LLM usage', Component: LlmUsagePage },
  { path: '/simulation', label: 'Simulation', Component: SimulationPage },
]
