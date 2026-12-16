import { eq, useLiveQuery } from '@tanstack/react-db'
import {
  doneThreadIdsQuery,
  doneTotalsQuery,
  workersInProgressQuery
} from '#/lib/board-queries.ts'
import { workersCollection } from '#/stores/board.ts'

export const useWorkers = () => {
  const { data } = useLiveQuery({
    query: (builder) => {
      return builder.from({ worker: workersCollection })
    }
  })

  return data
}

export const useWorkersInProgress = () => {
  const { data } = useLiveQuery({
    query: workersInProgressQuery(workersCollection)
  })

  return data
}

export const useDoneThreadIds = (limit: number) => {
  const { data } = useLiveQuery({
    query: doneThreadIdsQuery(workersCollection, limit)
  })

  return data
}

export const useDoneTotals = () => {
  const { data } = useLiveQuery({ query: doneTotalsQuery(workersCollection) })

  return { count: data?.count ?? 0, spentUsd: data?.spentUsd ?? 0 }
}

export const useBoardWorker = (threadId: string) => {
  const { data } = useLiveQuery({
    query: (builder) => {
      return builder
        .from({ worker: workersCollection })
        .where(({ worker }) => {
          return eq(worker.threadId, threadId)
        })
        .findOne()
    }
  })

  return data
}
