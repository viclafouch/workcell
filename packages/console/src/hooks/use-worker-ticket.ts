import type { WorkerView } from '@workcell/core'
import { useTrackerTicket } from './use-tracker-ticket.ts'

export const useWorkerTicket = ({ subject }: Pick<WorkerView, 'subject'>) => {
  const { read } = useTrackerTicket(subject)

  return read !== null && read !== undefined && 'ticket' in read
    ? read.ticket
    : null
}
