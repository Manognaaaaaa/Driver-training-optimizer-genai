import {
  Bell, BellRing, CalendarDays, CirclePlay, Cpu, Database, GraduationCap, History, LayoutDashboard,
  MessageSquareWarning, Scale, ShieldCheck, type LucideIcon,
} from 'lucide-react'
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
  /** The sidebar icon, always shown next to the label. */
  icon?: LucideIcon
  /** Show a count of things waiting next to the link. */
  count?: 'alerts' | 'disruptions'
}

// Within a group, order here is the order in the sidebar.
export const APP_ROUTES: AppRoute[] = [
  { path: '/', label: 'Dashboard', Component: DashboardPage, group: 'Daily work', icon: LayoutDashboard },
  { path: '/alerts', label: 'Alerts', Component: AlertsPage, group: 'Daily work', icon: Bell, count: 'alerts' },
  { path: '/alerts/:id', label: 'Alert', Component: AlertDetailPage },
  { path: '/disruptions', label: 'Disruptions', Component: DisruptionsPage, group: 'Daily work', icon: MessageSquareWarning, count: 'disruptions' },
  { path: '/calendar', label: 'Calendar', Component: CalendarPage, group: 'Daily work', icon: CalendarDays },
  { path: '/courses', label: 'Courses', Component: CoursesPage, group: 'Data', icon: GraduationCap },
  { path: '/courses/:id', label: 'Course', Component: CourseDetailPage },
  { path: '/master-data', label: 'Master data', Component: MasterDataPage, group: 'Data', icon: Database },
  { path: '/reminders', label: 'Reminders', Component: RemindersPage, group: 'Data', icon: BellRing },
  { path: '/responsible-ai', label: 'Responsible AI', Component: ResponsibleAiPage, group: 'AI and checks', icon: ShieldCheck },
  { path: '/fairness', label: 'Fairness', Component: FairnessPage, group: 'AI and checks', icon: Scale },
  { path: '/llm-usage', label: 'LLM usage', Component: LlmUsagePage, group: 'AI and checks', icon: Cpu },
  { path: '/audit-log', label: 'Audit log', Component: AuditLogPage, group: 'AI and checks', icon: History },
  { path: '/simulation', label: 'Simulation', Component: SimulationPage, group: 'Demo', icon: CirclePlay },
  // Hidden: the design system preview for the team (no group, so not in the sidebar).
  { path: '/ui-kit', label: 'UI kit', Component: UiKitPage },
]
