import { CircleCheckIcon } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { StatusPill } from '#/components/status/status-pill.tsx'
import { Elapsed } from '#/components/time/elapsed.tsx'
import { TimeAgo } from '#/components/time/time-ago.tsx'
import { WorkerAvatar } from '#/components/worker/worker-avatar.tsx'
import { statusOfWorker } from '#/constants/worker-status.ts'
import { useWorkerTicket } from '#/hooks/use-worker-ticket.ts'
import { useBoardWorker } from '#/hooks/use-workers.ts'
import { threadIdsIn } from '#/lib/board-order.ts'
import { formatUsd } from '#/lib/money.ts'
import {
  BoardCard,
  BoardCardMotion,
  BoardColumn,
  BoardColumnEmpty,
  BoardColumnLink
} from './board-column.tsx'
import type { BoardWorker } from './board-worker.ts'

const STRETCHED_LINK =
  'outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-ring'

type DoneCardProps = {
  worker: BoardWorker
}

const DoneCard = ({ worker }: DoneCardProps) => {
  const ticket = useWorkerTicket(worker)

  return (
    <BoardCard>
      <span className="flex items-center gap-2 text-label text-muted-foreground">
        <WorkerAvatar name={worker.name} size="sm" />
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
      <Link
        to="/workers/$threadId"
        params={{ threadId: worker.threadId }}
        dir="auto"
        className={`line-clamp-2 text-card-title ${STRETCHED_LINK}`}
      >
        {ticket?.title ?? worker.topic}
      </Link>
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
        <span className="tabular">{formatUsd(worker.spentUsd)}</span>
        {worker.outcome === undefined ? null : (
          <TimeAgo value={worker.outcome.changedAt} className="ml-auto" />
        )}
      </span>
    </BoardCard>
  )
}

type DoneCardOfProps = {
  threadId: string
}

const DoneCardOf = ({ threadId }: DoneCardOfProps) => {
  const worker = useBoardWorker(threadId)

  return worker === undefined ? null : <DoneCard worker={worker} />
}

type BoardDoneColumnProps = {
  workers: readonly BoardWorker[]
  shownThreadIds: string
  finishedDays: number
}

export const BoardDoneColumn = ({
  workers,
  shownThreadIds,
  finishedDays
}: BoardDoneColumnProps) => {
  const spentUsd = workers.reduce((total, worker) => {
    return total + worker.spentUsd
  }, 0)

  return (
    <BoardColumn
      id="board-done"
      icon={CircleCheckIcon}
      title={`Done in ${finishedDays} days`}
      count={`${workers.length}, ${formatUsd(spentUsd)}`}
      footer={
        <BoardColumnLink to="/numbers" search={{ period: '30d' }}>
          All in Numbers
        </BoardColumnLink>
      }
    >
      {workers.length === 0 ? (
        <BoardColumnEmpty>
          {`No task ended in the last ${finishedDays} days.`}
        </BoardColumnEmpty>
      ) : (
        <ul aria-label="Tasks done lately" className="flex flex-col gap-2">
          {threadIdsIn(shownThreadIds).map((threadId) => {
            return (
              <BoardCardMotion key={threadId} threadId={threadId}>
                <DoneCardOf threadId={threadId} />
              </BoardCardMotion>
            )
          })}
        </ul>
      )}
    </BoardColumn>
  )
}
