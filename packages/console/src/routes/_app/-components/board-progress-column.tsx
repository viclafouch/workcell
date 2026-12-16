import { ZapIcon } from 'lucide-react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { PullRequestLine } from '#/components/pull-request/pull-request-line.tsx'
import { Elapsed } from '#/components/time/elapsed.tsx'
import { SpendLabel } from '#/components/worker/spend-meter.tsx'
import { WorkerAvatar } from '#/components/worker/worker-avatar.tsx'
import { WorkerState } from '#/components/worker/worker-state.tsx'
import { statusOfWorker } from '#/constants/worker-status.ts'
import { useWorkerTicket } from '#/hooks/use-worker-ticket.ts'
import { useBoardWorker } from '#/hooks/use-workers.ts'
import { threadIdsIn } from '#/lib/board-order.ts'
import { getCapacityQueryOpts } from '#/queries/workers.ts'
import {
  BoardCard,
  BoardCardMotion,
  BoardColumn,
  BoardColumnEmpty
} from './board-column.tsx'
import type { BoardWorker } from './board-worker.ts'
import { WorkerLinks } from './worker-links.tsx'

const STRETCHED_LINK =
  'outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-ring'

type ProgressCardProps = {
  worker: BoardWorker
}

const ProgressCard = ({ worker }: ProgressCardProps) => {
  const ticket = useWorkerTicket(worker)

  return (
    <BoardCard status={statusOfWorker(worker).tone}>
      <span className="flex items-center gap-2">
        <WorkerAvatar name={worker.name} />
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
      <Link
        to="/workers/$threadId"
        params={{ threadId: worker.threadId }}
        dir="auto"
        className={`line-clamp-2 text-card-title ${STRETCHED_LINK}`}
      >
        {ticket?.title ?? worker.topic}
      </Link>
      <PullRequestLine worker={worker} />
      <span className="flex items-center gap-3 border-t pt-2 text-sm text-muted-foreground">
        <Elapsed since={worker.startedAt} />
        <SpendLabel spentUsd={worker.spentUsd} budgetUsd={worker.budgetUsd} />
        <span className="ml-auto">
          <WorkerLinks worker={worker} />
        </span>
      </span>
    </BoardCard>
  )
}

type ProgressCardOfProps = {
  threadId: string
}

const ProgressCardOf = ({ threadId }: ProgressCardOfProps) => {
  const worker = useBoardWorker(threadId)

  return worker === undefined ? null : <ProgressCard worker={worker} />
}

type BoardProgressColumnProps = {
  workers: readonly BoardWorker[]
  shownThreadIds: string
}

export const BoardProgressColumn = ({
  workers,
  shownThreadIds
}: BoardProgressColumnProps) => {
  const capacityQuery = useSuspenseQuery(getCapacityQueryOpts())

  return (
    <BoardColumn
      id="board-progress"
      icon={ZapIcon}
      title="In progress"
      count={`${workers.length} of ${capacityQuery.data} places`}
    >
      {workers.length === 0 ? (
        <BoardColumnEmpty>
          No worker runs. The next task handed to the bot starts one here.
        </BoardColumnEmpty>
      ) : (
        <ul aria-label="Workers in progress" className="flex flex-col gap-2">
          {threadIdsIn(shownThreadIds).map((threadId) => {
            return (
              <BoardCardMotion key={threadId} threadId={threadId}>
                <ProgressCardOf threadId={threadId} />
              </BoardCardMotion>
            )
          })}
        </ul>
      )}
    </BoardColumn>
  )
}
