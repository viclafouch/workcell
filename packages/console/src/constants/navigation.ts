import {
  ChartLineIcon,
  FlaskConicalIcon,
  LayoutDashboardIcon,
  ListOrderedIcon,
  MessageSquareExclamationPointIcon,
  type LucideIcon
} from 'lucide-react'

export type NavigationItem = {
  to: '/' | '/queue' | '/numbers' | '/feedback'
  label: string
  icon: LucideIcon
}

type UpcomingItem = {
  label: string
  icon: LucideIcon
}

export const OVERVIEW_ITEMS = [
  { to: '/', label: 'Board', icon: LayoutDashboardIcon },
  { to: '/queue', label: 'Queue', icon: ListOrderedIcon },
  { to: '/numbers', label: 'Numbers', icon: ChartLineIcon },
  {
    to: '/feedback',
    label: 'Feedback',
    icon: MessageSquareExclamationPointIcon
  }
] as const satisfies readonly NavigationItem[]

export const UPCOMING_ITEMS = [
  { label: 'Eval set', icon: FlaskConicalIcon }
] as const satisfies readonly UpcomingItem[]

export const SIDEBAR_STATE_COOKIE = 'sidebar_state'
