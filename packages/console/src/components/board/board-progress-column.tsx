import type React from 'react'
import { ZapIcon } from 'lucide-react'
import { PullRequestLine } from '#/components/pull-request/pull-request-line.tsx'
import { Elapsed } from '#/components/time/elapsed.tsx'
import { SpendLabel } from '#/components/worker/spend-meter.tsx'
import { WorkerAvatar } from '#/components/worker/worker-avatar.tsx'
import { WorkerState } from '#/components/worker/worker-state.tsx'
import { STRETCHED_LINK } from '#/constants/link-classes.ts'
import { statusOfWorker } from '#/constants/worker-status.ts'
import type { BoardCardFacts } from '#/server/board-read.ts'
import type { ChatMark, IntegrationMarks } from '#/server/console-context.ts'
import {
  BoardCard,
  BoardColumn,
  BoardColumnEmpty,
  type WorkerLinkComponent
} from './board-column.tsx'
import { WorkerLinks } from './worker-links.tsx'

type ProgressCardHeadProps = Pick<BoardCardFacts, 'worker' | 'ticket'> & {
  iconUrl: string | undefined
}

const ProgressCardHead = ({
  worker,
  ticket,
  iconUrl
}: ProgressCardHeadProps) => {
  return (
    <span className="flex items-center gap-2">
      <WorkerAvatar iconUrl={iconUrl} />
      <span className="flex min-w-0 flex-col">
        <span dir="auto" className="text-sm font-semibold">
          {worker.name}
        </span>
        <span className="truncate font-mono text-label text-muted-foreground">
          {ticket?.key ?? worker.repository}
        </span>
      </span>
      <span className="ml-auto shrink-0">
        <WorkerState worker={worker} />
      </span>
    </span>
  )
}

type ProgressCardProps = Omit<BoardCardFacts, 'pullRequest'> & {
  pullRequest: BoardCardFacts['pullRequest'] | undefined
  marks: IntegrationMarks | undefined
  chatMarks: readonly ChatMark[] | undefined
  iconUrl: string | undefined
  WorkerLink: WorkerLinkComponent
}

export const ProgressCard = ({
  worker,
  ticket,
  pullRequest,
  marks,
  chatMarks,
  iconUrl,
  WorkerLink
}: ProgressCardProps) => {
  return (
    <BoardCard status={statusOfWorker(worker).tone}>
      <ProgressCardHead worker={worker} ticket={ticket} iconUrl={iconUrl} />
      <WorkerLink
        worker={worker}
        className={`line-clamp-2 text-card-title ${STRETCHED_LINK}`}
      >
        {ticket?.title ?? worker.topic}
      </WorkerLink>
      <PullRequestLine worker={worker} pullRequest={pullRequest} />
      <span className="flex items-center gap-3 border-t pt-2 text-sm text-muted-foreground">
        <Elapsed since={worker.startedAt} />
        <SpendLabel spentUsd={worker.spentUsd} budgetUsd={worker.budgetUsd} />
        <span className="ml-auto">
          <WorkerLinks
            worker={worker}
            ticket={ticket}
            marks={marks}
            chatMarks={chatMarks}
          />
        </span>
      </span>
    </BoardCard>
  )
}

type BoardProgressColumnProps = {
  count: number
  capacity: number
  children: React.ReactNode
}

export const BoardProgressColumn = ({
  count,
  capacity,
  children
}: BoardProgressColumnProps) => {
  return (
    <BoardColumn
      id="board-progress"
      icon={ZapIcon}
      title="In progress"
      count={`${count} of ${capacity} places`}
    >
      {count === 0 ? (
        <BoardColumnEmpty>
          No worker runs. The next task handed to the orchestrator starts one
          here.
        </BoardColumnEmpty>
      ) : (
        <ul aria-label="Workers in progress" className="flex flex-col gap-2">
          {children}
        </ul>
      )}
    </BoardColumn>
  )
}
