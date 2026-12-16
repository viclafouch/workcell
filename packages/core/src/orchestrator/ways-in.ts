import {
  ticketsInLine,
  type QueuedTicket,
  type Tracker
} from '#/tracker/ticket.ts'

export type WayIn = {
  fact: string
  tracker: Pick<Tracker, 'name' | 'queue'>
}

export type QueuedOnAWay = { tracker: string; ticket: QueuedTicket }

export function createWaysIn() {
  const ways = new Set<WayIn>()

  return {
    add: (way: WayIn): Disposable => {
      ways.add(way)

      return {
        [Symbol.dispose]: () => {
          ways.delete(way)
        }
      }
    },
    facts: () => {
      return ways
        .values()
        .map(({ fact }) => {
          return fact
        })
        .toArray()
    },
    queued: (): QueuedOnAWay[] => {
      return ways
        .values()
        .flatMap(({ tracker }) => {
          return ticketsInLine(tracker.queue).map((ticket) => {
            return { tracker: tracker.name, ticket }
          })
        })
        .toArray()
    }
  }
}

export type WaysIn = ReturnType<typeof createWaysIn>
