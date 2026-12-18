import { useQuery } from '@tanstack/react-query'
import { getOrchestratorStatusQueryOpts } from '#/queries/host-status.ts'

export const useOrchestratorStatus = () => {
  return useQuery(getOrchestratorStatusQueryOpts())
}

export const useIsOrchestratorThreadActive = (threadId: string) => {
  const orchestratorStatusQuery = useOrchestratorStatus()
  const status = orchestratorStatusQuery.data?.get(threadId)

  return status === 'running' || status === 'waiting'
}
