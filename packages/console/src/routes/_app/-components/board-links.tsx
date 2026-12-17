import type React from 'react'
import { cn } from 'cn'
import { ChevronRightIcon } from 'lucide-react'
import { createLink, Link, type LinkComponent } from '@tanstack/react-router'
import type { WorkerLinkProps } from '#/components/board/board-column.tsx'

type ColumnAnchorProps = React.ComponentProps<'a'>

const ColumnAnchor = ({ className, children, ...props }: ColumnAnchorProps) => {
  return (
    <a
      {...props}
      className={cn(
        'press inline-flex items-center gap-1 rounded-sm text-label text-muted-foreground hover:text-foreground focus-visible:focus-ring',
        className
      )}
    >
      {children}
      <ChevronRightIcon aria-hidden className="size-3.5" />
    </a>
  )
}

const CreatedColumnLink = createLink(ColumnAnchor)

export const BoardColumnLink: LinkComponent<typeof ColumnAnchor> = (props) => {
  return <CreatedColumnLink {...props} />
}

type RouteWorkerLinkProps = WorkerLinkProps

export const RouteWorkerLink = ({
  worker,
  className,
  children
}: RouteWorkerLinkProps) => {
  return (
    <Link
      to="/workers/$threadId"
      params={{ threadId: worker.threadId }}
      dir="auto"
      className={className}
    >
      {children}
    </Link>
  )
}
