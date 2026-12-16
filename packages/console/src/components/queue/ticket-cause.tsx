import type { QueuedTicket } from '@workcell/core'

type TicketCauseProps = Pick<QueuedTicket, 'blocker' | 'startFailure'> & {
  className?: string
}

export const TicketCause = ({
  blocker,
  startFailure,
  className
}: TicketCauseProps) => {
  if (blocker !== undefined) {
    return (
      <span data-status="failed" className={className}>
        <span className="text-status">{blocker}</span>
      </span>
    )
  }

  return startFailure === undefined ? null : (
    <span data-status="waiting" className={className}>
      <span className="text-status">
        Its worker failed to start. The host tries again at its next poll.
      </span>{' '}
      <span className="text-muted-foreground">{startFailure}</span>
    </span>
  )
}
