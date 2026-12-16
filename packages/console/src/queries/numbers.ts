import { queryOptions } from '@tanstack/react-query'
import type { Period } from '#/lib/numbers.ts'
import { listFinishedTasks } from '#/server/numbers.functions.ts'

export const FINISHED_TASKS_QUERY_KEY = ['finished-tasks'] as const

export const listFinishedTasksQueryOpts = (period: Period) => {
  return queryOptions({
    queryKey: [...FINISHED_TASKS_QUERY_KEY, period],
    queryFn: () => {
      return listFinishedTasks({ data: { period } })
    }
  })
}
