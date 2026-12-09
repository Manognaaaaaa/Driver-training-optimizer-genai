import type { ComponentType } from 'react'
import AlertDetailPage from './pages/AlertDetailPage'
import AlertsPage from './pages/AlertsPage'
import AuditLogPage from './pages/AuditLogPage'
import CalendarPage from './pages/CalendarPage'
import CourseDetailPage from './pages/CourseDetailPage'
import CoursesPage from './pages/CoursesPage'
import DashboardPage from './pages/DashboardPage'
import DisruptionsPage from './pages/DisruptionsPage'
import FairnessPage from './pages/FairnessPage'
import LlmUsagePage from './pages/LlmUsagePage'
import MasterDataPage from './pages/MasterDataPage'
import RemindersPage from './pages/RemindersPage'
import ResponsibleAiPage from './pages/ResponsibleAiPage'
import SimulationPage from './pages/SimulationPage'

export interface AppRoute {
  path: string
  label: string
  Component: ComponentType
  /** Routable but not shown in the sidebar. */
  hidden?: boolean
}

// Order here is the order in the sidebar.
export const APP_ROUTES: AppRoute[] = [
  { path: '/', label: 'Dashboard', Component: DashboardPage },
  { path: '/courses', label: 'Courses', Component: CoursesPage },
  { path: '/courses/:id', label: 'Course', Component: CourseDetailPage, hidden: true },
  { path: '/master-data', label: 'Master data', Component: MasterDataPage },
  { path: '/calendar', label: 'Calendar', Component: CalendarPage },
  { path: '/alerts', label: 'Alerts', Component: AlertsPage },
  { path: '/alerts/:id', label: 'Alert', Component: AlertDetailPage, hidden: true },
  { path: '/disruptions', label: 'Disruptions', Component: DisruptionsPage },
  { path: '/reminders', label: 'Reminders', Component: RemindersPage },
  { path: '/responsible-ai', label: 'Responsible AI', Component: ResponsibleAiPage },
  { path: '/fairness', label: 'Fairness', Component: FairnessPage },
  { path: '/audit-log', label: 'Audit log', Component: AuditLogPage },
  { path: '/llm-usage', label: 'LLM usage', Component: LlmUsagePage },
  { path: '/simulation', label: 'Simulation', Component: SimulationPage },
]
