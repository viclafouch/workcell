import { useTrackerTicket } from '#/hooks/use-tracker-ticket.ts'
import { NoTicketNote, TicketReadView } from './ticket-read-view.tsx'

type TicketReadProps = {
  ticketKey: string
}

const TicketRead = ({ ticketKey }: TicketReadProps) => {
  const { read, isError } = useTrackerTicket(ticketKey)

  if (isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        The host did not answer. The ticket reads again when the pull request of
        the worker changes.
      </p>
    )
  }

  return <TicketReadView ticketKey={ticketKey} read={read} />
}

type TicketPanelProps = {
  subject: string | undefined
}

export const TicketPanel = ({ subject }: TicketPanelProps) => {
  if (subject === undefined) {
    return <NoTicketNote />
  }

  return <TicketRead ticketKey={subject} />
}
