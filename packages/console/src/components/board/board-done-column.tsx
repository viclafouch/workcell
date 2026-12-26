import type React from 'react'
import { CircleCheckIcon } from 'lucide-react'
import { StatusPill } from '#/components/status/status-pill.tsx'
import { Elapsed } from '#/components/time/elapsed.tsx'
import { TimeAgo } from '#/components/time/time-ago.tsx'
import { WorkerAvatar } from '#/components/worker/worker-avatar.tsx'
import { STRETCHED_LINK } from '#/constants/link-classes.ts'
import { statusOfWorker } from '#/constants/worker-status.ts'
import { formatUsd } from '#/lib/money.ts'
import type { BoardCardFacts } from '#/server/board-read.ts'
import {
  BoardCard,
  BoardColumn,
  BoardColumnEmpty,
  type WorkerLinkComponent
} from './board-column.tsx'

type DoneCardProps = Pick<BoardCardFacts, 'worker' | 'ticket'> & {
  iconUrl: string | undefined
  WorkerLink: WorkerLinkComponent
}

export const DoneCard = ({
  worker,
  ticket,
  iconUrl,
  WorkerLink
}: DoneCardProps) => {
  return (
    <BoardCard>
      <span className="flex items-center gap-2 text-label text-muted-foreground">
        <WorkerAvatar iconUrl={iconUrl} size="sm" />
        <span dir="auto" className="font-semibold text-foreground">
          {worker.name}
        </span>
        {ticket === null ? null : (
          <span className="font-mono whitespace-nowrap">{ticket.key}</span>
        )}
        <span className="ml-auto shrink-0">
          <StatusPill status={statusOfWorker(worker)} />
        </span>
      </span>
      <WorkerLink
        worker={worker}
        className={`line-clamp-2 text-card-title ${STRETCHED_LINK}`}
      >
        {ticket?.title ?? worker.topic}
      </WorkerLink>
      <span className="flex items-center gap-3 text-label text-muted-foreground">
        {worker.outcome === undefined ? null : (
          <span>
            took{' '}
            <Elapsed
              since={worker.startedAt}
              until={worker.outcome.changedAt}
            />
          </span>
        )}
        <span className="tabular-nums">{formatUsd(worker.spentUsd)}</span>
        {worker.outcome === undefined ? null : (
          <TimeAgo value={worker.outcome.changedAt} className="ml-auto" />
        )}
      </span>
    </BoardCard>
  )
}

type BoardDoneColumnProps = {
  count: number
  totals: { count: number; spentUsd: number }
  finishedDays: number
  children: React.ReactNode
  footer?: React.ReactNode
}

export const BoardDoneColumn = ({
  count,
  totals,
  finishedDays,
  footer,
  children
}: BoardDoneColumnProps) => {
  return (
    <BoardColumn
      id="board-done"
      icon={CircleCheckIcon}
      title={`Done in ${finishedDays} days`}
      count={`${totals.count}, ${formatUsd(totals.spentUsd)}`}
      footer={footer}
    >
      {count === 0 ? (
        <BoardColumnEmpty>
          {`No task ended in the last ${finishedDays} days.`}
        </BoardColumnEmpty>
      ) : (
        <ul aria-label="Tasks done lately" className="flex flex-col gap-2">
          {children}
        </ul>
      )}
    </BoardColumn>
  )
}
