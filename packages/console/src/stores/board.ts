import { AsyncRetryer } from '@tanstack/pacer'
import {
  createCollection,
  type Collection,
  type SyncConfig
} from '@tanstack/react-db'
import { createIsomorphicFn } from '@tanstack/react-start'
import type { QueueRow, TicketDetails } from '@workcell/core'
import {
  followBoard,
  type BoardMessage,
  type TrackerRow
} from '#/server/board.functions.ts'
import type { WorkerWithLinks } from '#/server/workers.functions.ts'

const FIRST_RECONNECT_DELAY_MS = 1000

const LONGEST_RECONNECT_DELAY_MS = 10_000

type RowsName = BoardMessage['collection']

type SyncParams<Row extends object> = Parameters<
  SyncConfig<Row, string>['sync']
>[0]

type RowsChange<Row> =
  | { type: 'snapshot'; rows: Row[] }
  | { type: 'upsert'; row: Row }
  | { type: 'delete'; key: string }

type RowsWriter = {
  show: (message: BoardMessage) => void
  reportLost: (error: unknown) => void
}

class BoardClosedError extends Error {
  constructor() {
    super('The host closed the board.')
    this.name = 'BoardClosedError'
  }
}

const writers = new Map<RowsName, RowsWriter>()

const showRows = <Row extends object>(
  {
    begin,
    write,
    commit,
    markReady,
    reportHealthy,
    collection
  }: SyncParams<Row>,
  change: RowsChange<Row>
) => {
  if (change.type === 'snapshot') {
    begin({ snapshot: true })

    for (const row of change.rows) {
      write({ type: 'insert', value: row })
    }

    void commit()
    markReady()
    reportHealthy()

    return
  }

  begin()

  if (change.type === 'upsert') {
    const key = collection.getKeyFromItem(change.row)
    write({
      type: collection.has(key) ? 'update' : 'insert',
      value: change.row
    })
  } else if (collection.has(change.key)) {
    write({ type: 'delete', key: change.key })
  }

  void commit()
}

const showMessage = (message: BoardMessage) => {
  writers.get(message.collection)?.show(message)
}

const reportLost = (error: unknown) => {
  for (const writer of writers.values()) {
    writer.reportLost(error)
  }
}

const followOnce = async (signal: AbortSignal) => {
  const retryer = new AsyncRetryer(followBoard, {
    maxAttempts: Infinity,
    baseWait: FIRST_RECONNECT_DELAY_MS,
    maxWait: LONGEST_RECONNECT_DELAY_MS,
    throwOnError: false,
    onError: reportLost
  })
  const stopRetrying = () => {
    retryer.abort()
  }
  signal.addEventListener('abort', stopRetrying, { once: true })
  const stream = await retryer.execute()
  signal.removeEventListener('abort', stopRetrying)

  if (stream === undefined) {
    return
  }

  if (signal.aborted) {
    await stream.cancel()

    return
  }

  await stream.pipeTo(new WritableStream({ write: showMessage }), { signal })
  throw new BoardClosedError()
}

const waitBeforeTheNextBoard = async () => {
  const { promise, resolve } = Promise.withResolvers<null>()
  setTimeout(resolve, FIRST_RECONNECT_DELAY_MS, null)
  await promise
}

const followFromNow = async (signal: AbortSignal) => {
  try {
    await followOnce(signal)
  } catch (error) {
    if (!signal.aborted) {
      reportLost(error)
    }
  }

  if (!signal.aborted) {
    await waitBeforeTheNextBoard()
    void followFromNow(signal)
  }
}

let connection: AbortController | null = null

let isReconnectPlanned = false

const reconnect = createIsomorphicFn()
  .server(() => {})
  .client(() => {
    if (isReconnectPlanned) {
      return
    }

    isReconnectPlanned = true
    queueMicrotask(() => {
      isReconnectPlanned = false
      connection?.abort()
      connection = new AbortController()
      void followFromNow(connection.signal)
    })
  })

type BoardRowsParams<Row extends object> = {
  name: RowsName
  getKey: (row: Row) => string
  changeOf: (message: BoardMessage) => RowsChange<Row> | null
}

const boardRows = <Row extends object>({
  name,
  getKey,
  changeOf
}: BoardRowsParams<Row>): Collection<Row, string> => {
  return createCollection<Row, string>({
    id: name,
    getKey,
    startSync: true,
    gcTime: 0,
    sync: {
      rowUpdateMode: 'full',
      sync: (params) => {
        const writer: RowsWriter = {
          show: (message) => {
            const change = changeOf(message)

            if (change !== null) {
              showRows(params, change)
            }
          },
          reportLost: (error) => {
            if (params.collection.status === 'ready') {
              params.reportError(error)
            }
          }
        }
        writers.set(name, writer)
        reconnect()

        return () => {
          if (writers.get(name) === writer) {
            writers.delete(name)
          }
        }
      }
    }
  })
}

export const workersCollection = boardRows<WorkerWithLinks>({
  name: 'workers',
  getKey: ({ threadId }) => {
    return threadId
  },
  changeOf: (message) => {
    return message.collection === 'workers' ? message : null
  }
})

export const queueCollection = boardRows<QueueRow>({
  name: 'queue',
  getKey: ({ key }) => {
    return key
  },
  changeOf: (message) => {
    return message.collection === 'queue' ? message : null
  }
})

export const ticketsCollection = boardRows<TicketDetails>({
  name: 'tickets',
  getKey: ({ key }) => {
    return key
  },
  changeOf: (message) => {
    return message.collection === 'tickets' ? message : null
  }
})

export const trackerCollection = boardRows<TrackerRow>({
  name: 'tracker',
  getKey: ({ id }) => {
    return id
  },
  changeOf: (message) => {
    return message.collection === 'tracker' ? message : null
  }
})
