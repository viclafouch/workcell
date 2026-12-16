import { AsyncQueuer } from '@tanstack/pacer'
import { createServerFn } from '@tanstack/react-start'
import type { QueueRow, TicketDetails, WorkerView } from '@workcell/core'
import {
  withoutVirtualProps,
  type LiveRows,
  type PlainRow
} from '@workcell/core/live'
import type { ConsoleContext } from './console-context.ts'
import { withLinks, type WorkerWithLinks } from './workers.functions.ts'

export type TrackerRow = {
  id: 'tracker'
  tracker: string | null
  failure: string | null
}

type RowsMessage<Name extends string, Row> = { collection: Name } & (
  | { type: 'snapshot'; rows: Row[] }
  | { type: 'upsert'; row: Row }
  | { type: 'delete'; key: string }
)

export type BoardMessage =
  | RowsMessage<'workers', WorkerWithLinks>
  | RowsMessage<'queue', QueueRow>
  | RowsMessage<'tickets', TicketDetails>
  | RowsMessage<'tracker', TrackerRow>

type Rows<Row extends object> = Pick<
  LiveRows<Row>['rows'],
  'subscribeChanges' | 'toArray'
>

type RowsChange<Shown> =
  | { type: 'snapshot'; rows: Shown[] }
  | { type: 'upsert'; row: Shown }
  | { type: 'delete'; key: string }

type FollowRowsParams<Row extends object, Shown> = {
  rows: Rows<Row>
  show: (row: PlainRow<Row>) => Shown | Promise<Shown>
  send: (change: () => Promise<RowsChange<Shown>>) => void
}

const followRows = <Row extends object, Shown>({
  rows,
  show,
  send
}: FollowRowsParams<Row, Shown>) => {
  const shown = rows.toArray
  send(async () => {
    return {
      type: 'snapshot',
      rows: await Promise.all(
        shown.map((row) => {
          return show(withoutVirtualProps(row))
        })
      )
    }
  })

  return rows.subscribeChanges((changes) => {
    for (const change of changes) {
      send(async () => {
        return change.type === 'delete'
          ? { type: 'delete', key: change.key }
          : {
              type: 'upsert',
              row: await show(withoutVirtualProps(change.value))
            }
      })
    }
  })
}

const noRows = async () => {
  return { type: 'snapshot' as const, rows: [] }
}

const asIs = <Row>(row: Row) => {
  return row
}

const streamBoard = (context: ConsoleContext, workers: Rows<WorkerView>) => {
  const stop = new AbortController()

  return new ReadableStream<BoardMessage>({
    start: (controller) => {
      const messages = new AsyncQueuer(
        async (message: () => Promise<BoardMessage>) => {
          controller.enqueue(await message())
        },
        { concurrency: 1 }
      )
      const send = (message: () => Promise<BoardMessage>) => {
        messages.addItem(message)
      }
      const sendWorkers = (
        change: () => Promise<RowsChange<WorkerWithLinks>>
      ) => {
        send(async () => {
          return { collection: 'workers', ...(await change()) }
        })
      }
      const sendQueue = (change: () => Promise<RowsChange<QueueRow>>) => {
        send(async () => {
          return { collection: 'queue', ...(await change()) }
        })
      }
      const sendTickets = (
        change: () => Promise<RowsChange<TicketDetails>>
      ) => {
        send(async () => {
          return { collection: 'tickets', ...(await change()) }
        })
      }
      const { tracker } = context
      const chatThreadUrls = new Map<string, Promise<string | null>>()
      const sendTracker = () => {
        send(async () => {
          return {
            collection: 'tracker',
            type: 'snapshot',
            rows: [
              {
                id: 'tracker',
                tracker: tracker?.name ?? null,
                failure: tracker?.queue.failure.get() ?? null
              }
            ]
          }
        })
      }
      sendTracker()

      if (tracker === undefined) {
        sendQueue(noRows)
        sendTickets(noRows)
      }

      const subscriptions = [
        followRows({
          rows: workers,
          show: async (worker: WorkerView) => {
            return withLinks(context, worker, chatThreadUrls)
          },
          send: sendWorkers
        }),
        ...(tracker === undefined
          ? []
          : [
              followRows({
                rows: tracker.queue.rows,
                show: asIs<QueueRow>,
                send: sendQueue
              }),
              followRows({
                rows: tracker.tickets.rows,
                show: asIs<TicketDetails>,
                send: sendTickets
              }),
              tracker.queue.failure.subscribe(sendTracker)
            ])
      ]
      stop.signal.addEventListener('abort', () => {
        for (const subscription of subscriptions) {
          subscription.unsubscribe()
        }

        messages.stop()
        messages.clear()
      })
    },
    cancel: () => {
      stop.abort()
    }
  })
}

export const followBoard = createServerFn({ method: 'GET' }).handler(
  async ({ context }) => {
    const workers = await context.workers.board()
    await workers.toArrayWhenReady()

    return streamBoard(context, workers)
  }
)
