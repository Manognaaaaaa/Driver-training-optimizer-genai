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
import UiKitPage from './pages/UiKitPage'

export const NAV_GROUPS = ['Daily work', 'Data', 'AI and checks', 'Demo'] as const
export type NavGroup = (typeof NAV_GROUPS)[number]

export interface AppRoute {
  path: string
  label: string
  Component: ComponentType
  /** The sidebar section. Routes without one are routable but not in the sidebar. */
  group?: NavGroup
  /** Show a count of things waiting next to the link. */
  count?: 'alerts' | 'disruptions'
}

// Within a group, order here is the order in the sidebar.
export const APP_ROUTES: AppRoute[] = [
  { path: '/', label: 'Dashboard', Component: DashboardPage, group: 'Daily work' },
  { path: '/alerts', label: 'Alerts', Component: AlertsPage, group: 'Daily work', count: 'alerts' },
  { path: '/alerts/:id', label: 'Alert', Component: AlertDetailPage },
  { path: '/disruptions', label: 'Disruptions', Component: DisruptionsPage, group: 'Daily work', count: 'disruptions' },
  { path: '/calendar', label: 'Calendar', Component: CalendarPage, group: 'Daily work' },
  { path: '/courses', label: 'Courses', Component: CoursesPage, group: 'Data' },
  { path: '/courses/:id', label: 'Course', Component: CourseDetailPage },
  { path: '/master-data', label: 'Master data', Component: MasterDataPage, group: 'Data' },
  { path: '/reminders', label: 'Reminders', Component: RemindersPage, group: 'Data' },
  { path: '/responsible-ai', label: 'Responsible AI', Component: ResponsibleAiPage, group: 'AI and checks' },
  { path: '/fairness', label: 'Fairness', Component: FairnessPage, group: 'AI and checks' },
  { path: '/llm-usage', label: 'LLM usage', Component: LlmUsagePage, group: 'AI and checks' },
  { path: '/audit-log', label: 'Audit log', Component: AuditLogPage, group: 'AI and checks' },
  { path: '/simulation', label: 'Simulation', Component: SimulationPage, group: 'Demo' },
  // Hidden: the design system preview for the team (no group, so not in the sidebar).
  { path: '/ui-kit', label: 'UI kit', Component: UiKitPage },
]
