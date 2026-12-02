import { useQuery } from '@tanstack/react-query'
import type { WorkerView } from '@workcell/core'
import { getTicketQueryOpts } from '#/queries/tickets.ts'
import type { TicketRead } from '#/server/tickets.functions.ts'

const ticketOfRead = (read: TicketRead | null) => {
  return read !== null && 'ticket' in read ? read.ticket : null
}

export const useWorkerTicket = ({
  subject,
  lastActiveAt
}: Pick<WorkerView, 'subject' | 'lastActiveAt'>) => {
  const ticketQuery = useQuery({
    ...getTicketQueryOpts(subject ?? '', lastActiveAt),
    enabled: subject !== undefined,
    select: ticketOfRead
  })

  return ticketQuery.data ?? null
}
