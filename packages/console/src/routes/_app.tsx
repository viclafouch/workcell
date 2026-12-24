import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet } from '@tanstack/react-router'
import { AppHeader } from '#/components/shell/app-header.tsx'
import { AppShellSkeleton } from '#/components/shell/app-shell-skeleton.tsx'
import { AppSidebar } from '#/components/shell/app-sidebar.tsx'
import { SidebarProvider } from '#/components/ui/sidebar-provider.tsx'
import { SidebarInset } from '#/components/ui/sidebar.tsx'
import { TooltipProvider } from '#/components/ui/tooltip.tsx'
import { DEFAULT_BRAND_NAME, pageTitleOf } from '#/constants/brand.ts'
import { useOrchestratorStatus } from '#/hooks/use-host-status.ts'
import { useListsFollowTheBoard } from '#/hooks/use-lists-follow-the-board.ts'
import { readIsSidebarOpen } from '#/lib/sidebar-state.ts'
import { getBrandQueryOpts } from '#/queries/brand.ts'
import { getChatMarksQueryOpts } from '#/queries/chat.ts'
import { getIntegrationMarksQueryOpts } from '#/queries/marks.ts'
import { getHasOrchestratorQueryOpts } from '#/queries/orchestrator-threads.ts'

const TOOLTIP_DELAY_MS = 400

const OrchestratorHostEvents = () => {
  useOrchestratorStatus()

  return null
}

const AppLayout = () => {
  const brand = Route.useLoaderData()
  const hasOrchestratorQuery = useSuspenseQuery(getHasOrchestratorQueryOpts())
  useListsFollowTheBoard()

  return (
    <TooltipProvider delay={TOOLTIP_DELAY_MS}>
      {hasOrchestratorQuery.data ? <OrchestratorHostEvents /> : null}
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
      context.queryClient.query(getHasOrchestratorQueryOpts())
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
