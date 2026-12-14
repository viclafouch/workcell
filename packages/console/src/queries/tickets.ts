import {
  keepPreviousData,
  queryOptions,
  skipToken
} from '@tanstack/react-query'
import { getTicket } from '#/server/tickets.functions.ts'

export const getTicketQueryOpts = (
  key: string | undefined,
  workerActiveAt: number | undefined
) => {
  return queryOptions({
    queryKey: ['ticket', key ?? null, workerActiveAt ?? null],
    queryFn:
      key === undefined
        ? skipToken
        : () => {
            return getTicket({ data: { key } })
          },
    staleTime: Infinity,
    placeholderData: keepPreviousData
  })
}
