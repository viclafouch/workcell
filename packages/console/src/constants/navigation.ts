import {
  ActivityIcon,
  ChartLineIcon,
  FlaskConicalIcon,
  ListOrderedIcon,
  MessageSquareWarningIcon,
  type LucideIcon
} from 'lucide-react'

export type NavigationItem = {
  to: '/' | '/queue' | '/numbers' | '/feedback'
  label: string
  icon: LucideIcon
}

export type UpcomingItem = {
  label: string
  icon: LucideIcon
}

export const OVERVIEW_ITEMS = [
  { to: '/', label: 'Now', icon: ActivityIcon },
  { to: '/queue', label: 'Queue', icon: ListOrderedIcon },
  { to: '/numbers', label: 'Numbers', icon: ChartLineIcon },
  { to: '/feedback', label: 'Feedback', icon: MessageSquareWarningIcon }
] as const satisfies readonly NavigationItem[]

export const UPCOMING_ITEMS = [
  { label: 'Eval set', icon: FlaskConicalIcon }
] as const satisfies readonly UpcomingItem[]

export const SIDEBAR_STATE_COOKIE = 'sidebar_state'

export const BOT_THREADS_IN_SIDEBAR = 5
