import { Link, useMatchRoute } from '@tanstack/react-router'
import type { WorkerView } from '@workcell/core'
import {
  SidebarGroup,
  SidebarGroupLabel
} from '#/components/ui/sidebar-group.tsx'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem
} from '#/components/ui/sidebar-menu.tsx'
import { StatusDot } from '#/components/worker/status-dot.tsx'
import { statusOfWorker } from '#/constants/worker-status.ts'

type MenuWorker = Pick<
  WorkerView,
  | 'threadId'
  | 'name'
  | 'topic'
  | 'phase'
  | 'outcome'
  | 'pullRequest'
  | 'sandboxFailure'
>

type WorkerMenuItemProps = {
  worker: MenuWorker
  onNavigate: () => void
}

const WorkerMenuItem = ({ worker, onNavigate }: WorkerMenuItemProps) => {
  const matchRoute = useMatchRoute()
  const status = statusOfWorker(worker)

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={`${worker.name}, ${status.label.toLowerCase()}: ${worker.topic}`}
        isActive={Boolean(
          matchRoute({
            to: '/workers/$threadId',
            params: { threadId: worker.threadId }
          })
        )}
        render={
          <Link
            to="/workers/$threadId"
            params={{ threadId: worker.threadId }}
            onClick={onNavigate}
          />
        }
      >
        <span className="grid size-4 shrink-0 place-items-center">
          <StatusDot tone={status.tone} />
        </span>
        <span dir="auto" className="shrink-0 font-medium">
          {worker.name}
        </span>
        <span dir="auto" className="min-w-0 truncate text-muted-foreground">
          {worker.topic}
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

type SidebarWorkerGroupProps = {
  label: string
  workers: readonly MenuWorker[] | undefined
  onNavigate: () => void
}

export const SidebarWorkerGroup = ({
  label,
  workers,
  onNavigate
}: SidebarWorkerGroupProps) => {
  if (workers === undefined || workers.length === 0) {
    return null
  }

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarMenu>
        {workers.map((worker) => {
          return (
            <WorkerMenuItem
              key={worker.threadId}
              worker={worker}
              onNavigate={onNavigate}
            />
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )
}
