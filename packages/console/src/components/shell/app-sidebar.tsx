import { useQuery } from '@tanstack/react-query'
import { Link, useMatchRoute } from '@tanstack/react-router'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar
} from '#/components/ui/sidebar.tsx'
import {
  OVERVIEW_ITEMS,
  UPCOMING_ITEMS,
  type NavigationItem
} from '#/constants/navigation.ts'
import {
  matchIsUnfinished,
  sortByAttention
} from '#/constants/worker-status.ts'
import { listFeedbackQueryOpts } from '#/queries/feedback.ts'
import { getQueueQueryOpts } from '#/queries/queue.ts'
import { listWorkersQueryOpts } from '#/queries/workers.ts'
import type { ConsoleBrand } from '#/server/console-context.ts'
import { BrandMark } from './brand-mark.tsx'
import { SidebarResizer } from './sidebar-resizer.tsx'
import { SidebarWorkerGroup } from './sidebar-workers.tsx'

const BADGE_MEANINGS: Partial<Record<NavigationItem['to'], string>> = {
  '/': 'Workers in progress',
  '/queue': 'Tickets that wait for a worker',
  '/feedback': 'Reports'
}

type AppSidebarProps = {
  brand: ConsoleBrand
}

export const AppSidebar = ({ brand }: AppSidebarProps) => {
  const matchRoute = useMatchRoute()
  const { setOpenMobile } = useSidebar()
  const workersQuery = useQuery(listWorkersQueryOpts())
  const feedbackQuery = useQuery(listFeedbackQueryOpts())
  const queueQuery = useQuery(getQueueQueryOpts())
  const unfinished = sortByAttention(
    (workersQuery.data ?? []).filter(matchIsUnfinished)
  )
  const badges: Partial<Record<NavigationItem['to'], number>> = {
    '/': unfinished.length,
    '/queue':
      queueQuery.data === null ||
      queueQuery.data === undefined ||
      'failure' in queueQuery.data
        ? 0
        : queueQuery.data.tickets.length,
    '/feedback': feedbackQuery.data?.length ?? 0
  }
  const navigationItems = OVERVIEW_ITEMS.filter(({ to }) => {
    return to !== '/queue' || queueQuery.data !== null
  })
  const closeOnPhone = () => {
    setOpenMobile(false)
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip={brand.name}
              render={
                <Link to="/" aria-label={brand.name} onClick={closeOnPhone} />
              }
            >
              <BrandMark brand={brand} />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Sections" className="contents">
          <SidebarGroup>
            <SidebarMenu>
              {navigationItems.map(({ to, label, icon: Icon }) => {
                const count = badges[to] ?? 0
                const meaning = BADGE_MEANINGS[to]
                const hasBadge = count > 0 && meaning !== undefined

                return (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton
                      tooltip={
                        hasBadge
                          ? `${label}: ${count} ${meaning.toLowerCase()}`
                          : label
                      }
                      isActive={Boolean(matchRoute({ to }))}
                      render={<Link to={to} onClick={closeOnPhone} />}
                    >
                      <Icon aria-hidden />
                      <span>{label}</span>
                    </SidebarMenuButton>
                    {hasBadge ? (
                      <SidebarMenuBadge className="tabular">
                        <span className="sr-only">{meaning}: </span>
                        {count}
                      </SidebarMenuBadge>
                    ) : null}
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
          <SidebarWorkerGroup
            label="In progress"
            workers={unfinished}
            onNavigate={closeOnPhone}
          />
          <SidebarGroup className="mt-auto">
            <SidebarGroupLabel>Coming</SidebarGroupLabel>
            <SidebarMenu>
              {UPCOMING_ITEMS.map(({ label, icon: Icon }) => {
                return (
                  <SidebarMenuItem key={label}>
                    <SidebarMenuButton
                      render={<span />}
                      className="text-muted-foreground hover:bg-transparent hover:text-muted-foreground"
                    >
                      <Icon aria-hidden />
                      <span>{label}</span>
                    </SidebarMenuButton>
                    <SidebarMenuBadge className="text-muted-foreground">
                      Soon
                    </SidebarMenuBadge>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter className="px-4 pb-3 text-label text-muted-foreground group-data-[collapsible=icon]:hidden">
        Read only. Steer the workers from the chat.
      </SidebarFooter>
      <SidebarResizer />
    </Sidebar>
  )
}
