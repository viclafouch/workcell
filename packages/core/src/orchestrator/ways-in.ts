import type { QueuedTicket, Tracker } from '#/tracker/ticket.ts'

export type WayIn = {
  fact: string
  tracker: Pick<Tracker, 'name' | 'queue'>
}

export type QueuedOnAWay = { tracker: string; ticket: QueuedTicket }

async function readableQueueOf(tracker: WayIn['tracker']) {
  try {
    return await tracker.queue()
  } catch {
    return []
  }
}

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
    queued: async (): Promise<QueuedOnAWay[]> => {
      const queues = await Promise.all(
        ways.values().map(async ({ tracker }) => {
          const tickets = await readableQueueOf(tracker)

          return tickets.map((ticket) => {
            return { tracker: tracker.name, ticket }
          })
        })
      )

      return queues.flat()
    }
  }
}

export type WaysIn = ReturnType<typeof createWaysIn>
