import { useQuery } from '@tanstack/react-query'
import { getBotStatusQueryOpts } from '#/queries/host-status.ts'

export const useBotStatus = () => {
  return useQuery(getBotStatusQueryOpts())
}

export const useIsBotThreadActive = (threadId: string) => {
  const botStatusQuery = useBotStatus()
  const status = botStatusQuery.data?.get(threadId)

  return status === 'running' || status === 'waiting'
}
