import React from 'react'
import type { LucideIcon } from 'lucide-react'
import type { WorkerView } from '@workcell/core'

type BoardColumnProps = {
  id: string
  icon: LucideIcon
  title: string
  count: string
  children: React.ReactNode
  footer?: React.ReactNode
}

export const BoardColumn = ({
  id,
  icon: Icon,
  title,
  count,
  children,
  footer
}: BoardColumnProps) => {
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-muted/40"
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b bg-card px-4">
        <Icon aria-hidden className="size-4 text-muted-foreground" />
        <h2 id={id} className="text-sm font-semibold">
          {title}
        </h2>
        <span className="ml-auto text-label text-muted-foreground tabular">
          {count}
        </span>
      </header>
      <div className="flex flex-1 flex-col gap-2 p-2">{children}</div>
      {footer === undefined ? null : (
        <footer className="border-t bg-card px-4 py-2">{footer}</footer>
      )}
    </section>
  )
}

type BoardCardProps = {
  children: React.ReactNode
  status?: string
}

export const BoardCard = ({ children, status }: BoardCardProps) => {
  return (
    <li
      data-status={status}
      className="relative flex flex-col gap-3 rounded-md border bg-card p-4 hover:border-foreground/25 data-[status=failed]:border-status-failed/60 data-[status=failed]:bg-status-failed/6 data-[status=waiting]:border-status-waiting/60 data-[status=waiting]:bg-status-waiting/6"
    >
      {children}
    </li>
  )
}

type BoardCardMotionProps = {
  threadId: string
  children: React.ReactNode
}

export const BoardCardMotion = ({
  threadId,
  children
}: BoardCardMotionProps) => {
  return (
    <React.ViewTransition
      name={`board-worker-${threadId}`}
      enter="board-card-enter"
      exit="board-card-exit"
      share="board-card-move"
      update="board-card-move"
      default="none"
    >
      {children}
    </React.ViewTransition>
  )
}

type BoardColumnEmptyProps = {
  children: React.ReactNode
}

export const BoardColumnEmpty = ({ children }: BoardColumnEmptyProps) => {
  return (
    <p className="grid flex-1 place-items-center px-4 py-8 text-center text-sm text-balance text-muted-foreground">
      {children}
    </p>
  )
}

export type WorkerLinkProps = {
  worker: Pick<WorkerView, 'threadId' | 'name'>
  className: string
  children: React.ReactNode
}

export type WorkerLinkComponent = React.ComponentType<WorkerLinkProps>

type BoardGridProps = {
  children: React.ReactNode
}

export const BoardGrid = ({ children }: BoardGridProps) => {
  return (
    <div className="grid items-start gap-(--spacing-gutter) @5xl/main:grid-cols-3 @5xl/main:*:row-start-1 @5xl/main:*:first:col-start-2">
      {children}
    </div>
  )
}
