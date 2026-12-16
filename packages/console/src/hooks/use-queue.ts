import { eq, useLiveQuery } from '@tanstack/react-db'
import type { QueuedTicket } from '@workcell/core'
import { queueCollection, trackerCollection } from '#/stores/board.ts'

type QueueRead =
  | { tracker: string; tickets: QueuedTicket[] }
  | { tracker: string; failure: string }

export const useTracker = () => {
  const { data } = useLiveQuery({
    query: (builder) => {
      return builder
        .from({ tracker: trackerCollection })
        .where(({ tracker }) => {
          return eq(tracker.id, 'tracker')
        })
        .findOne()
    }
  })

  return data
}

export const useQueueRead = (): QueueRead | null | undefined => {
  const known = useTracker()
  const { data: tickets } = useLiveQuery({
    query: (builder) => {
      return builder.from({ ticket: queueCollection }).orderBy(({ ticket }) => {
        return ticket.place
      }, 'asc')
    }
  })

  if (known === undefined) {
    return undefined
  }

  if (known.tracker === null) {
    return null
  }

  if (known.failure !== null && tickets.length === 0) {
    return { tracker: known.tracker, failure: known.failure }
  }

  return { tracker: known.tracker, tickets }
}
