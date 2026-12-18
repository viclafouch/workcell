import type { SessionIndexEntry } from '@tanstack/ai-persistence'
import { queryOptions } from '@tanstack/react-query'
import { createHostClient } from '#/lib/harness.ts'
import { getHasOrchestrator } from '#/server/orchestrator-threads.functions.ts'

const ORCHESTRATOR_THREADS_PAGE = 20

export const ORCHESTRATOR_THREADS_QUERY_KEY = ['orchestrator-threads'] as const

export const getHasOrchestratorQueryOpts = () => {
  return queryOptions({
    queryKey: ['has-orchestrator'],
    queryFn: () => {
      return getHasOrchestrator()
    },
    staleTime: Infinity
  })
}

export const titleOfThread = ({ title }: Pick<SessionIndexEntry, 'title'>) => {
  return title ?? 'Untitled thread'
}

export const listOrchestratorThreadsQueryOpts = () => {
  return queryOptions({
    queryKey: ORCHESTRATOR_THREADS_QUERY_KEY,
    queryFn: async ({ client }) => {
      if (!(await client.query(getHasOrchestratorQueryOpts()))) {
        return null
      }

      const page = await createHostClient('orchestrator').sessions.list({
        limit: ORCHESTRATOR_THREADS_PAGE
      })

      return page.entries
    }
  })
}
