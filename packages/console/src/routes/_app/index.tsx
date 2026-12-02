import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { DONE_TASKS_SHOWN } from '#/constants/board.ts'
import {
  matchIsUnfinished,
  sortByAttention
} from '#/constants/worker-status.ts'
import { getQueueQueryOpts } from '#/queries/queue.ts'
import { getTicketQueryOpts } from '#/queries/tickets.ts'
import {
  getCapacityQueryOpts,
  getFinishedDaysQueryOpts,
  listWorkersQueryOpts
} from '#/queries/workers.ts'
import { BoardDoneColumn } from './-components/board-done-column.tsx'
import { BoardProgressColumn } from './-components/board-progress-column.tsx'
import { BoardQueueColumn } from './-components/board-queue-column.tsx'

const BoardPage = () => {
  const workersQuery = useSuspenseQuery(listWorkersQueryOpts())
  const finishedDaysQuery = useSuspenseQuery(getFinishedDaysQueryOpts())
  const unfinished = sortByAttention(
    workersQuery.data.filter(matchIsUnfinished)
  )
  const finished = workersQuery.data.filter((worker) => {
    return !matchIsUnfinished(worker)
  })

  return (
    <div className="page">
      <h1 className="sr-only">Board</h1>
      <div className="grid items-start gap-(--spacing-gutter) @5xl/main:grid-cols-3 @5xl/main:*:row-start-1 @5xl/main:*:first:col-start-2">
        <BoardProgressColumn workers={unfinished} />
        <BoardQueueColumn />
        <BoardDoneColumn
          workers={finished}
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
      context.queryClient.query(listWorkersQueryOpts()),
      context.queryClient.query(getCapacityQueryOpts()),
      context.queryClient.query(getFinishedDaysQueryOpts()),
      context.queryClient.query(getQueueQueryOpts()).catch(() => {
        return null
      })
    ])
    const shownWorkers = [
      ...workers.filter(matchIsUnfinished),
      ...workers
        .filter((worker) => {
          return !matchIsUnfinished(worker)
        })
        .slice(0, DONE_TASKS_SHOWN)
    ]

    await Promise.all(
      shownWorkers.flatMap(({ subject, lastActiveAt }) => {
        return subject === undefined
          ? []
          : [
              context.queryClient
                .query(getTicketQueryOpts(subject, lastActiveAt))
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
