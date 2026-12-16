import React from 'react'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { DONE_TASKS_SHOWN } from '#/constants/board.ts'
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
import { BoardDoneColumn } from './-components/board-done-column.tsx'
import { BoardProgressColumn } from './-components/board-progress-column.tsx'
import { BoardQueueColumn } from './-components/board-queue-column.tsx'

const BoardPage = () => {
  const finishedDaysQuery = useSuspenseQuery(getFinishedDaysQueryOpts())
  const inProgress = React.useDeferredValue(useWorkersInProgress())
  const done = React.useDeferredValue(useDoneThreadIds(DONE_TASKS_SHOWN))
  const doneTotals = useDoneTotals()

  return (
    <div className="page">
      <h1 className="sr-only">Board</h1>
      <div className="grid items-start gap-(--spacing-gutter) @5xl/main:grid-cols-3 @5xl/main:*:row-start-1 @5xl/main:*:first:col-start-2">
        <BoardProgressColumn workers={inProgress} />
        <BoardQueueColumn />
        <BoardDoneColumn
          workers={done}
          totals={doneTotals}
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
