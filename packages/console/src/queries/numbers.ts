import { queryOptions } from '@tanstack/react-query'
import type { Period } from '#/lib/numbers.ts'
import { listFinishedTasks } from '#/server/numbers.functions.ts'
import { WORKERS_QUERY_KEY } from './workers.ts'

export const listFinishedTasksQueryOpts = (period: Period) => {
  return queryOptions({
    queryKey: [...WORKERS_QUERY_KEY, 'finished', period],
    queryFn: () => {
      return listFinishedTasks({ data: { period } })
    }
  })
}
