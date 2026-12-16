import { useQuery } from '@tanstack/react-query'
import { useRouteContext } from '@tanstack/react-router'
import { getHostStatusQueryOpts } from '#/queries/host-status.ts'
import type { HarnessName } from '#/server/console-context.ts'

export const useHostStatus = (harness: HarnessName) => {
  const { hostConnection } = useRouteContext({ from: '__root__' })

  return useQuery(
    getHostStatusQueryOpts(
      harness,
      harness === 'worker' ? hostConnection : null
    )
  )
}

export const useIsThreadActive = (harness: HarnessName, threadId: string) => {
  const hostStatusQuery = useHostStatus(harness)
  const status = hostStatusQuery.data?.get(threadId)

  return status === 'running' || status === 'waiting'
}
