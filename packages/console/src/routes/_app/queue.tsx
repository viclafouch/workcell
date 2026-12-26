import {
  InboxIcon,
  TicketIcon,
  TriangleExclamationPointIcon
} from 'lucide-react'
import { createFileRoute } from '@tanstack/react-router'
import type { QueuedTicket } from '@workcell/core'
import { QueueList } from '#/components/queue/queue-list.tsx'
import { PlacesLine } from '#/components/worker/places-line.tsx'
import { useQueueRead } from '#/hooks/use-queue.ts'
import { useWorkers } from '#/hooks/use-workers.ts'
import {
  blockedSentence,
  startableTicketsOf,
  waitSentence
} from '#/lib/queue.ts'
import { getCapacityQueryOpts } from '#/queries/workers.ts'
import { queueCollection, workersCollection } from '#/stores/board.ts'
import { EmptySection } from './-components/empty-section.tsx'

type QueueTicketsProps = {
  tracker: string
  tickets: readonly QueuedTicket[]
}

const QueueTickets = ({ tracker, tickets }: QueueTicketsProps) => {
  const blockedCount = tickets.length - startableTicketsOf(tickets).length
  const workers = useWorkers()

  return (
    <div className="page">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl leading-tight font-semibold sm:text-4xl">
          {waitSentence(tracker, tickets.length)}
        </h1>
        {tickets.length === 0 ? null : (
          <p
            data-status={blockedCount === 0 ? 'idle' : 'failed'}
            className="text-lg text-status"
          >
            {blockedSentence(blockedCount)}
          </p>
        )}
        <PlacesLine workers={workers} />
      </div>
      {tickets.length === 0 ? (
        <EmptySection
          icon={InboxIcon}
          title="The queue is empty"
          description={`A ticket handed to the orchestrator in ${tracker} shows here until a worker takes it.`}
        />
      ) : (
        <QueueList tickets={tickets} label={`Tickets waiting in ${tracker}`} />
      )}
    </div>
  )
}

const QueuePage = () => {
  const queue = useQueueRead()

  if (queue === undefined) {
    return null
  }

  if (queue === null) {
    return (
      <div className="page">
        <EmptySection
          icon={TicketIcon}
          title="This host reads no tracker"
          description="Work reaches the workers through the chat alone, so no ticket waits in line."
        />
      </div>
    )
  }

  if ('failure' in queue) {
    return (
      <div className="page">
        <EmptySection
          icon={TriangleExclamationPointIcon}
          title={`${queue.tracker} gave no queue`}
          description={queue.failure}
        />
      </div>
    )
  }

  return <QueueTickets tracker={queue.tracker} tickets={queue.tickets} />
}

export const Route = createFileRoute('/_app/queue')({
  staticData: { section: 'Overview', crumb: 'Queue' },
  loader: async ({ context }) => {
    await Promise.all([
      queueCollection.preload(),
      workersCollection.preload(),
      context.queryClient.query(getCapacityQueryOpts())
    ])
  },
  head: () => {
    return { meta: [{ title: 'Queue' }] }
  },
  component: QueuePage
})
