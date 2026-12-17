import React from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { BoardCardMotion, BoardGrid } from '#/components/board/board-column.tsx'
import { BoardDoneColumn } from '#/components/board/board-done-column.tsx'
import { BoardProgressColumn } from '#/components/board/board-progress-column.tsx'
import { BoardQueueColumn } from '#/components/board/board-queue-column.tsx'
import { DONE_TASKS_SHOWN } from '#/constants/board.ts'
import { useQueueRead } from '#/hooks/use-queue.ts'
import {
  useDoneThreadIds,
  useDoneTotals,
  useWorkersInProgress
} from '#/hooks/use-workers.ts'
import { getTicketQueryOpts } from '#/queries/tickets.ts'
import {
  getCapacityQueryOpts,
  getFinishedDaysQueryOpts
} from '#/queries/workers.ts'
import { queueCollection, workersCollection } from '#/stores/board.ts'
import { DoneCardOf, ProgressCardOf } from './-components/board-cards.tsx'
import { BoardColumnLink } from './-components/board-links.tsx'

const BoardPage = () => {
  const finishedDaysQuery = useSuspenseQuery(getFinishedDaysQueryOpts())
  const capacityQuery = useSuspenseQuery(getCapacityQueryOpts())
  const queue = useQueueRead()
  const inProgress = React.useDeferredValue(useWorkersInProgress())
  const done = React.useDeferredValue(useDoneThreadIds(DONE_TASKS_SHOWN))
  const doneTotals = useDoneTotals()

  return (
    <div className="page">
      <h1 className="sr-only">Board</h1>
      <BoardGrid>
        <BoardProgressColumn
          count={inProgress.length}
          capacity={capacityQuery.data}
        >
          {inProgress.map(({ threadId }) => {
            return (
              <BoardCardMotion key={threadId} threadId={threadId}>
                <ProgressCardOf threadId={threadId} />
              </BoardCardMotion>
            )
          })}
        </BoardProgressColumn>
        <BoardQueueColumn
          queue={queue}
          footer={<BoardColumnLink to="/queue">Whole queue</BoardColumnLink>}
        />
        <BoardDoneColumn
          count={done.length}
          totals={doneTotals}
          finishedDays={finishedDaysQuery.data}
          footer={
            <BoardColumnLink to="/numbers" search={{ period: '30d' }}>
              All in Numbers
            </BoardColumnLink>
          }
        >
          {done.map(({ threadId }) => {
            return (
              <BoardCardMotion key={threadId} threadId={threadId}>
                <DoneCardOf threadId={threadId} />
              </BoardCardMotion>
            )
          })}
        </BoardDoneColumn>
      </BoardGrid>
    </div>
  )
}

export const Route = createFileRoute('/_app/')({
  staticData: { section: 'Overview', crumb: 'Board' },
  loader: async ({ context }) => {
    const [workers] = await Promise.all([
      workersCollection.toArrayWhenReady(),
      context.queryClient.query(getCapacityQueryOpts()),
      context.queryClient.query(getFinishedDaysQueryOpts()),
      queueCollection.preload()
    ])
    await Promise.all(
      workers.flatMap(({ subject }) => {
        return subject === undefined
          ? []
          : [
              context.queryClient
                .query(getTicketQueryOpts(subject))
                .catch(() => {
                  return null
                })
            ]
      })
    )
  },
  head: () => {
    return { meta: [{ title: 'Board' }] }
  },
  component: BoardPage
})
