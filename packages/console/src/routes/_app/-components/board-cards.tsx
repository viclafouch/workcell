import { useQuery } from '@tanstack/react-query'
import { DoneCard } from '#/components/board/board-done-column.tsx'
import { ProgressCard } from '#/components/board/board-progress-column.tsx'
import { useWorkerTicket } from '#/hooks/use-worker-ticket.ts'
import { useBoardWorker } from '#/hooks/use-workers.ts'
import { pullRequestOfRead } from '#/lib/reads.ts'
import { iconUrlOf } from '#/lib/worker-identities.ts'
import { getChatMarksQueryOpts } from '#/queries/chat.ts'
import { getIntegrationMarksQueryOpts } from '#/queries/marks.ts'
import { getPullRequestQueryOpts } from '#/queries/pull-requests.ts'
import { listWorkerIdentitiesQueryOpts } from '#/queries/workers.ts'
import { RouteWorkerLink } from './board-links.tsx'
import type { BoardWorker } from './board-worker.ts'

type LiveProgressCardProps = {
  worker: BoardWorker
}

const LiveProgressCard = ({ worker }: LiveProgressCardProps) => {
  const ticket = useWorkerTicket(worker)
  const pullRequestQuery = useQuery({
    ...getPullRequestQueryOpts(worker.pullRequest, worker.pullRequestRevision),
    select: pullRequestOfRead
  })
  const marksQuery = useQuery(getIntegrationMarksQueryOpts())
  const chatMarksQuery = useQuery(getChatMarksQueryOpts())
  const identitiesQuery = useQuery(listWorkerIdentitiesQueryOpts())

  return (
    <ProgressCard
      worker={worker}
      ticket={ticket}
      pullRequest={pullRequestQuery.data}
      marks={marksQuery.data}
      chatMarks={chatMarksQuery.data}
      iconUrl={iconUrlOf(identitiesQuery.data, worker.name)}
      WorkerLink={RouteWorkerLink}
    />
  )
}

type ProgressCardOfProps = {
  threadId: string
}

export const ProgressCardOf = ({ threadId }: ProgressCardOfProps) => {
  const worker = useBoardWorker(threadId)

  return worker === undefined ? null : <LiveProgressCard worker={worker} />
}

type LiveDoneCardProps = {
  worker: BoardWorker
}

const LiveDoneCard = ({ worker }: LiveDoneCardProps) => {
  const ticket = useWorkerTicket(worker)
  const identitiesQuery = useQuery(listWorkerIdentitiesQueryOpts())

  return (
    <DoneCard
      worker={worker}
      ticket={ticket}
      iconUrl={iconUrlOf(identitiesQuery.data, worker.name)}
      WorkerLink={RouteWorkerLink}
    />
  )
}

type DoneCardOfProps = {
  threadId: string
}

export const DoneCardOf = ({ threadId }: DoneCardOfProps) => {
  const worker = useBoardWorker(threadId)

  return worker === undefined ? null : <LiveDoneCard worker={worker} />
}
