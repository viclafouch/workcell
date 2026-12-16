import type { HostEvent } from '@tanstack/ai-harness/client'
import {
  experimental_streamedQuery as streamedQuery,
  queryOptions,
  type QueryClient
} from '@tanstack/react-query'
import { createHostClient } from '#/lib/harness.ts'
import type { HostConnectionAtom } from '#/lib/host-connection.ts'
import type { HarnessName } from '#/server/console-context.ts'
import { BOT_THREADS_QUERY_KEY } from './bot-threads.ts'
import { CHAT_THREADS_QUERY_KEY } from './chat.ts'
import { FEEDBACK_QUERY_KEY } from './feedback.ts'
import { FINISHED_TASKS_QUERY_KEY } from './numbers.ts'

const REFRESHED_LISTS = {
  worker: [FINISHED_TASKS_QUERY_KEY, FEEDBACK_QUERY_KEY],
  bot: [BOT_THREADS_QUERY_KEY, FEEDBACK_QUERY_KEY, CHAT_THREADS_QUERY_KEY]
} as const satisfies Record<HarnessName, readonly (readonly string[])[]>

const LIST_CHANGES = new Set<HostEvent['type']>([
  'status',
  'session',
  'session-deleted'
])

const FIRST_RECONNECT_DELAY_MS = 1000

const LONGEST_RECONNECT_DELAY_MS = 10_000

type ThreadStatus = Extract<HostEvent, { type: 'status' }>['status']

type HostStatus = ReadonlyMap<string, ThreadStatus>

class HostStreamClosedError extends Error {
  constructor() {
    super('The host closed its event stream.')
    this.name = 'HostStreamClosedError'
  }
}

const refreshLists = (client: QueryClient, harness: HarnessName) => {
  for (const queryKey of REFRESHED_LISTS[harness]) {
    void client.invalidateQueries({ queryKey }, { cancelRefetch: false })
  }
}

const withEvent = (status: HostStatus, event: HostEvent): HostStatus => {
  if (event.type === 'status') {
    return new Map(status).set(event.threadId, event.status)
  }

  if (event.type === 'session-deleted') {
    const next = new Map(status)
    next.delete(event.threadId)

    return next
  }

  return status
}

type HostEventsParams = {
  harness: HarnessName
  signal: AbortSignal
  client: QueryClient
  connection: HostConnectionAtom | null
}

const markLost = (
  connection: HostConnectionAtom | null,
  signal: AbortSignal
) => {
  if (connection !== null && !signal.aborted) {
    connection.set(connection.get() === 'open' ? 'reconnecting' : 'lost')
  }
}

const markOpen = (connection: HostConnectionAtom | null) => {
  const isReconnect = connection !== null && connection.get() !== 'connecting'
  connection?.set('open')

  return isReconnect
}

async function* hostEventsWhileOpen({
  harness,
  signal,
  client,
  connection
}: HostEventsParams) {
  const hostClient = createHostClient(harness, {
    onOpen: () => {
      if (markOpen(connection)) {
        refreshLists(client, harness)
      }
    }
  })

  try {
    for await (const event of hostClient.hostEvents({ signal })) {
      if (LIST_CHANGES.has(event.type)) {
        refreshLists(client, harness)
      }

      yield event
    }
  } catch (error) {
    markLost(connection, signal)
    throw error
  }

  if (signal.aborted) {
    return
  }

  markLost(connection, signal)
  throw new HostStreamClosedError()
}

export const getHostStatusQueryOpts = (
  harness: HarnessName,
  connection: HostConnectionAtom | null
) => {
  return queryOptions({
    queryKey: ['host-status', harness],
    queryFn: streamedQuery({
      streamFn: ({ signal, client }) => {
        return hostEventsWhileOpen({ harness, signal, client, connection })
      },
      reducer: withEvent,
      initialValue: new Map<string, ThreadStatus>()
    }),
    staleTime: Infinity,
    gcTime: 0,
    retry: true,
    retryDelay: (failureCount) => {
      return Math.min(
        FIRST_RECONNECT_DELAY_MS * 2 ** failureCount,
        LONGEST_RECONNECT_DELAY_MS
      )
    }
  })
}
