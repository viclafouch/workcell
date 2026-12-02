import { queryOptions } from '@tanstack/react-query'
import {
  getCapacity,
  getFinishedDays,
  getWorker,
  getWorkerDiff,
  listWorkerIdentities,
  listWorkers
} from '#/server/workers.functions.ts'

export const WORKERS_QUERY_KEY = ['workers'] as const

export const listWorkersQueryOpts = () => {
  return queryOptions({
    queryKey: WORKERS_QUERY_KEY,
    queryFn: () => {
      return listWorkers()
    }
  })
}

export const getWorkerQueryOpts = (threadId: string) => {
  return queryOptions({
    queryKey: [...WORKERS_QUERY_KEY, threadId],
    queryFn: () => {
      return getWorker({ data: { threadId } })
    }
  })
}

export const getWorkerDiffQueryOpts = (threadId: string) => {
  return queryOptions({
    queryKey: [...WORKERS_QUERY_KEY, threadId, 'diff'],
    queryFn: () => {
      return getWorkerDiff({ data: { threadId } })
    },
    staleTime: 0,
    enabled: false
  })
}

export const getCapacityQueryOpts = () => {
  return queryOptions({
    queryKey: ['capacity'],
    queryFn: () => {
      return getCapacity()
    },
    staleTime: Infinity
  })
}

export const getFinishedDaysQueryOpts = () => {
  return queryOptions({
    queryKey: ['finished-days'],
    queryFn: () => {
      return getFinishedDays()
    },
    staleTime: Infinity
  })
}

export const listWorkerIdentitiesQueryOpts = () => {
  return queryOptions({
    queryKey: ['worker-identities'],
    queryFn: () => {
      return listWorkerIdentities()
    },
    staleTime: Infinity
  })
}
