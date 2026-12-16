import React from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { DONE_TASKS_SHOWN } from '#/constants/board.ts'
import {
  matchIsUnfinished,
  sortByAttention,
  sortByLatestEnd
} from '#/constants/worker-status.ts'
import { useWorkers } from '#/hooks/use-workers.ts'
import { threadIdsOf } from '#/lib/board-order.ts'
import { getTicketQueryOpts } from '#/queries/tickets.ts'
import {
  getCapacityQueryOpts,
  getFinishedDaysQueryOpts
} from '#/queries/workers.ts'
import { queueCollection, workersCollection } from '#/stores/board.ts'
import { BoardDoneColumn } from './-components/board-done-column.tsx'
import { BoardProgressColumn } from './-components/board-progress-column.tsx'
import { BoardQueueColumn } from './-components/board-queue-column.tsx'

const BoardPage = () => {
  const workers = useWorkers()
  const finishedDaysQuery = useSuspenseQuery(getFinishedDaysQueryOpts())
  const unfinished = sortByAttention(workers.filter(matchIsUnfinished))
  const finished = sortByLatestEnd(
    workers.filter((worker) => {
      return !matchIsUnfinished(worker)
    })
  )
  const progressOrder = React.useDeferredValue(threadIdsOf(unfinished))
  const doneOrder = React.useDeferredValue(
    threadIdsOf(finished.slice(0, DONE_TASKS_SHOWN))
  )

  return (
    <div className="page">
      <h1 className="sr-only">Board</h1>
      <div className="grid items-start gap-(--spacing-gutter) @5xl/main:grid-cols-3 @5xl/main:*:row-start-1 @5xl/main:*:first:col-start-2">
        <BoardProgressColumn
          workers={unfinished}
          shownThreadIds={progressOrder}
        />
        <BoardQueueColumn />
        <BoardDoneColumn
          workers={finished}
          shownThreadIds={doneOrder}
          finishedDays={finishedDaysQuery.data}
        />
      </div>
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
    const shownWorkers = [
      ...workers.filter(matchIsUnfinished),
      ...sortByLatestEnd(
        workers.filter((worker) => {
          return !matchIsUnfinished(worker)
        })
      ).slice(0, DONE_TASKS_SHOWN)
    ]

    await Promise.all(
      shownWorkers.flatMap(({ subject }) => {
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
