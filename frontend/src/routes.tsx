import {
  BellRing, CalendarDays, CirclePlay, Cpu, GraduationCap, History, House, MessageSquareWarning, ShieldCheck, Siren,
  Sun, ClipboardList, Shield, FlaskConical, Users, type LucideIcon,
} from 'lucide-react'
import type { ComponentType } from 'react'
import { W } from './lib/wording'
import AiChecksPage from './pages/AiChecksPage'
import AlertDetailPage from './pages/AlertDetailPage'
import AlertsPage from './pages/AlertsPage'
import AuditLogPage from './pages/AuditLogPage'
import CalendarPage from './pages/CalendarPage'
import CourseDetailPage from './pages/CourseDetailPage'
import CoursesPage from './pages/CoursesPage'
import DashboardPage from './pages/DashboardPage'
import DisruptionsPage from './pages/DisruptionsPage'
import LlmUsagePage from './pages/LlmUsagePage'
import MasterDataPage from './pages/MasterDataPage'
import RemindersPage from './pages/RemindersPage'
import SimulationPage from './pages/SimulationPage'
import UiKitPage from './pages/UiKitPage'

export const NAV_GROUPS = ['Today', 'Plan', 'Trust', 'Demo'] as const
export type NavGroup = (typeof NAV_GROUPS)[number]

export const NAV_GROUP_ICONS: Record<NavGroup, LucideIcon> = {
  Today: Sun,
  Plan: ClipboardList,
  Trust: Shield,
  Demo: FlaskConical,
}

/** The new address of each page. Use these for links, never a hand-written path. */
export const PATHS = {
  home: '/',
  problems: '/action-needed',
  problem: (id: number | string) => `/action-needed/${id}`,
  report: '/report',
  schedule: '/schedule',
  courses: '/courses',
  course: (id: number | string) => `/courses/${id}`,
  people: '/people',
  reminders: '/reminders',
  aiChecks: '/ai-checks',
  fairness: '/ai-checks?tab=fairness',
  activity: '/activity',
  aiUsage: '/ai-usage',
  demo: '/demo',
} as const

export interface AppRoute {
  path: string
  label: string
  Component: ComponentType
  /** The sidebar section. Routes without one are routable but not in the sidebar. */
  group?: NavGroup
  /** The sidebar icon, always shown next to the label. */
  icon?: LucideIcon
  /** Show a count of things waiting next to the link. */
  count?: 'problems' | 'reports'
  /** Where the first-visit tour points (data-tour on the sidebar link). */
  tour?: string
}

// Within a group, order here is the order in the sidebar.
export const APP_ROUTES: AppRoute[] = [
  { path: PATHS.home, label: W.home, Component: DashboardPage, group: 'Today', icon: House, tour: 'home' },
  { path: PATHS.problems, label: W.problems, Component: AlertsPage, group: 'Today', icon: Siren, count: 'problems', tour: 'problems' },
  { path: `${PATHS.problems}/:id`, label: W.problem, Component: AlertDetailPage },
  { path: PATHS.report, label: W.reportAProblem, Component: DisruptionsPage, group: 'Today', icon: MessageSquareWarning, count: 'reports', tour: 'report' },
  { path: PATHS.schedule, label: W.schedule, Component: CalendarPage, group: 'Plan', icon: CalendarDays },
  { path: PATHS.courses, label: W.courses, Component: CoursesPage, group: 'Plan', icon: GraduationCap },
  { path: '/courses/:id', label: 'Course', Component: CourseDetailPage },
  { path: PATHS.people, label: W.people, Component: MasterDataPage, group: 'Plan', icon: Users },
  { path: PATHS.reminders, label: W.reminders, Component: RemindersPage, group: 'Plan', icon: BellRing },
  { path: PATHS.aiChecks, label: W.aiChecks, Component: AiChecksPage, group: 'Trust', icon: ShieldCheck },
  { path: PATHS.activity, label: W.activity, Component: AuditLogPage, group: 'Trust', icon: History },
  { path: PATHS.aiUsage, label: W.aiUsage, Component: LlmUsagePage, group: 'Trust', icon: Cpu },
  { path: PATHS.demo, label: W.demo, Component: SimulationPage, group: 'Demo', icon: CirclePlay, tour: 'demo' },
  // Hidden: the design system preview for the team (no group, so not in the sidebar).
  { path: '/ui-kit', label: 'UI kit', Component: UiKitPage },
]

/** Old addresses still work: each sends you to its new page, keeping the id, query and #section. */
export const LEGACY_REDIRECTS: { from: string; to: string; query?: Record<string, string> }[] = [
  { from: '/dashboard', to: PATHS.home },
  { from: '/alerts', to: PATHS.problems },
  { from: '/alerts/:id', to: `${PATHS.problems}/:id` },
  { from: '/disruptions', to: PATHS.report },
  { from: '/calendar', to: PATHS.schedule },
  { from: '/master-data', to: PATHS.people },
  { from: '/responsible-ai', to: PATHS.aiChecks },
  { from: '/fairness', to: PATHS.aiChecks, query: { tab: 'fairness' } },
  { from: '/audit-log', to: PATHS.activity },
  { from: '/llm-usage', to: PATHS.aiUsage },
  { from: '/simulation', to: PATHS.demo },
]
