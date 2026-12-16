import { eq, useLiveQuery } from '@tanstack/react-db'
import { useQuery } from '@tanstack/react-query'
import { getTicketQueryOpts } from '#/queries/tickets.ts'
import type { TicketRead } from '#/server/tickets.functions.ts'
import { ticketsCollection } from '#/stores/board.ts'
import { useTracker } from './use-queue.ts'

const NO_KEY = ''

export const useTrackerTicket = (key: string | undefined) => {
  const known = useTracker()
  const { data: shown } = useLiveQuery({
    query: (builder) => {
      return builder
        .from({ ticket: ticketsCollection })
        .where(({ ticket }) => {
          return eq(ticket.key, key ?? NO_KEY)
        })
        .findOne()
    }
  })
  const ticketQuery = useQuery({
    ...getTicketQueryOpts(key),
    enabled: shown === undefined
  })

  const tracker = known?.tracker ?? null

  if (shown !== undefined && tracker !== null) {
    const read: TicketRead = { tracker, ticket: shown }

    return { read, isError: false }
  }

  return { read: ticketQuery.data, isError: ticketQuery.isError }
}
