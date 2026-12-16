import { CircleSlashIcon, InboxIcon } from 'lucide-react'
import type { QueuedTicket } from '@workcell/core'
import { TicketCause } from '#/components/queue/ticket-cause.tsx'
import { QUEUE_TICKETS_SHOWN } from '#/constants/board.ts'
import { useQueueRead } from '#/hooks/use-queue.ts'
import {
  BoardCard,
  BoardColumn,
  BoardColumnEmpty,
  BoardColumnLink
} from './board-column.tsx'

const STRETCHED_LINK =
  'outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:outline-ring'

const withRanks = (tickets: readonly QueuedTicket[]) => {
  let rank = 0

  return tickets.map((ticket) => {
    if (ticket.blocker !== undefined) {
      return { ticket, rank: null }
    }

    rank += 1

    return { ticket, rank }
  })
}

type QueueCardProps = {
  ticket: QueuedTicket
  rank: number | null
}

const QueueCard = ({ ticket, rank }: QueueCardProps) => {
  return (
    <BoardCard status={rank === null ? 'failed' : undefined}>
      <span className="flex items-center gap-2 text-label text-muted-foreground">
        {rank === null ? (
          <span data-status="failed" className="inline-flex">
            <CircleSlashIcon aria-hidden className="size-3.5 text-status" />
            <span className="sr-only">Cannot start</span>
          </span>
        ) : (
          <span className="font-semibold tabular">
            <span className="sr-only">Number </span>
            {rank}
          </span>
        )}
        <span className="font-mono whitespace-nowrap">{ticket.key}</span>
        <span className="ml-auto">{ticket.priority}</span>
      </span>
      <a
        href={ticket.url}
        target="_blank"
        rel="noreferrer"
        dir="auto"
        className={`line-clamp-2 text-card-title ${STRETCHED_LINK}`}
      >
        {ticket.title}
      </a>
      <TicketCause
        blocker={ticket.blocker}
        startFailure={ticket.startFailure}
        className="text-label"
      />
    </BoardCard>
  )
}

export const BoardQueueColumn = () => {
  const queue = useQueueRead()

  if (queue === undefined || queue === null) {
    return null
  }

  if ('failure' in queue) {
    return (
      <BoardColumn
        id="board-queue"
        icon={InboxIcon}
        title={`Waiting in ${queue.tracker}`}
        count="?"
      >
        <p data-status="failed" className="p-2 text-sm text-status">
          {queue.tracker} gave no queue: {queue.failure}
        </p>
      </BoardColumn>
    )
  }

  return (
    <BoardColumn
      id="board-queue"
      icon={InboxIcon}
      title={`Waiting in ${queue.tracker}`}
      count={String(queue.tickets.length)}
      footer={<BoardColumnLink to="/queue">Whole queue</BoardColumnLink>}
    >
      {queue.tickets.length === 0 ? (
        <BoardColumnEmpty>
          {`No ticket waits. A ticket handed to the bot in ${queue.tracker} shows here.`}
        </BoardColumnEmpty>
      ) : (
        <ol
          aria-label={`Next tickets in ${queue.tracker}`}
          className="flex flex-col gap-2"
        >
          {withRanks(queue.tickets.slice(0, QUEUE_TICKETS_SHOWN)).map(
            ({ ticket, rank }) => {
              return <QueueCard key={ticket.key} ticket={ticket} rank={rank} />
            }
          )}
        </ol>
      )}
    </BoardColumn>
  )
}
