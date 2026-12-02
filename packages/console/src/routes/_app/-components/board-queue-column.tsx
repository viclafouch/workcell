import { CircleSlashIcon, InboxIcon } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { QueuedTicket } from '@workcell/core'
import { QUEUE_TICKETS_SHOWN } from '#/constants/board.ts'
import { getQueueQueryOpts } from '#/queries/queue.ts'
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
        className={`line-clamp-2 text-sm ${STRETCHED_LINK}`}
      >
        {ticket.title}
      </a>
      {ticket.blocker === undefined ? null : (
        <span data-status="failed" className="text-label text-status">
          {ticket.blocker}
        </span>
      )}
    </BoardCard>
  )
}

export const BoardQueueColumn = () => {
  const queueQuery = useQuery(getQueueQueryOpts())

  if (queueQuery.data === undefined || queueQuery.data === null) {
    return null
  }

  if ('failure' in queueQuery.data) {
    return (
      <BoardColumn
        id="board-queue"
        icon={InboxIcon}
        title={`Waiting in ${queueQuery.data.tracker}`}
        count="?"
      >
        <p data-status="failed" className="p-2 text-sm text-status">
          {queueQuery.data.tracker} gave no queue: {queueQuery.data.failure}
        </p>
      </BoardColumn>
    )
  }

  return (
    <BoardColumn
      id="board-queue"
      icon={InboxIcon}
      title={`Waiting in ${queueQuery.data.tracker}`}
      count={String(queueQuery.data.tickets.length)}
      footer={<BoardColumnLink to="/queue">Whole queue</BoardColumnLink>}
    >
      {queueQuery.data.tickets.length === 0 ? (
        <BoardColumnEmpty>
          {`No ticket waits. A ticket handed to the bot in ${queueQuery.data.tracker} shows here.`}
        </BoardColumnEmpty>
      ) : (
        <ol
          aria-label={`Next tickets in ${queueQuery.data.tracker}`}
          className="flex flex-col gap-2"
        >
          {withRanks(queueQuery.data.tickets.slice(0, QUEUE_TICKETS_SHOWN)).map(
            ({ ticket, rank }) => {
              return <QueueCard key={ticket.key} ticket={ticket} rank={rank} />
            }
          )}
        </ol>
      )}
    </BoardColumn>
  )
}
