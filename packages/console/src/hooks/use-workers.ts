import { eq, useLiveQuery } from '@tanstack/react-db'
import { workersCollection } from '#/stores/board.ts'

export const useWorkers = () => {
  const { data } = useLiveQuery({
    query: (builder) => {
      return builder.from({ worker: workersCollection })
    }
  })

  return data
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
