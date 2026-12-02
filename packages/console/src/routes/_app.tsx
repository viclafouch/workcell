import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet } from '@tanstack/react-router'
import { AppHeader } from '#/components/shell/app-header.tsx'
import { AppShellSkeleton } from '#/components/shell/app-shell-skeleton.tsx'
import { AppSidebar } from '#/components/shell/app-sidebar.tsx'
import { SidebarInset, SidebarProvider } from '#/components/ui/sidebar.tsx'
import { TooltipProvider } from '#/components/ui/tooltip.tsx'
import { DEFAULT_BRAND_NAME, pageTitleOf } from '#/constants/brand.ts'
import { useHostStatus } from '#/hooks/use-host-status.ts'
import { readIsSidebarOpen } from '#/lib/sidebar-state.ts'
import { getHasBotQueryOpts } from '#/queries/bot-threads.ts'
import { getBrandQueryOpts } from '#/queries/brand.ts'
import { getChatMarksQueryOpts } from '#/queries/chat.ts'
import { getIntegrationMarksQueryOpts } from '#/queries/marks.ts'
import { listWorkersQueryOpts } from '#/queries/workers.ts'

const TOOLTIP_DELAY_MS = 400

const BotHostEvents = () => {
  useHostStatus('bot')

  return null
}

const AppLayout = () => {
  const brand = Route.useLoaderData()
  const hasBotQuery = useSuspenseQuery(getHasBotQueryOpts())
  useHostStatus('worker')

  return (
    <TooltipProvider delay={TOOLTIP_DELAY_MS}>
      {hasBotQuery.data ? <BotHostEvents /> : null}
      <SidebarProvider defaultOpen={readIsSidebarOpen()}>
        <AppSidebar brand={brand} />
        <SidebarInset id="main-content" className="@container/main min-w-0">
          <AppHeader />
          <Outlet />
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}

export const Route = createFileRoute('/_app')({
  loader: async ({ context }) => {
    const [brand] = await Promise.all([
      context.queryClient.query(getBrandQueryOpts()),
      context.queryClient.query(getChatMarksQueryOpts()),
      context.queryClient.query(getIntegrationMarksQueryOpts()),
      context.queryClient.query(getHasBotQueryOpts()),
      context.queryClient.query(listWorkersQueryOpts()).catch(() => {
        return null
      })
    ])

    return brand
  },
  head: ({ loaderData }) => {
    return {
      meta: [
        {
          title: pageTitleOf(loaderData?.name ?? DEFAULT_BRAND_NAME)
        }
      ]
    }
  },
  pendingComponent: AppShellSkeleton,
  component: AppLayout
})
