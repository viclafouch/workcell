import type { HostEvent } from '@tanstack/ai-harness/client'
import {
  experimental_streamedQuery as streamedQuery,
  queryOptions,
  type QueryClient
} from '@tanstack/react-query'
import { createHostClient } from '#/lib/harness.ts'
import { BOT_THREADS_QUERY_KEY } from './bot-threads.ts'
import { CHAT_THREADS_QUERY_KEY } from './chat.ts'
import { FEEDBACK_QUERY_KEY } from './feedback.ts'

const REFRESHED_LISTS = [
  BOT_THREADS_QUERY_KEY,
  FEEDBACK_QUERY_KEY,
  CHAT_THREADS_QUERY_KEY
]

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

const refreshLists = (client: QueryClient) => {
  for (const queryKey of REFRESHED_LISTS) {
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

type BotEventsParams = {
  signal: AbortSignal
  client: QueryClient
}

async function* botEventsWhileOpen({ signal, client }: BotEventsParams) {
  let hasOpened = false
  const hostClient = createHostClient('bot', {
    onOpen: () => {
      if (hasOpened) {
        refreshLists(client)
      }

      hasOpened = true
    }
  })

  for await (const event of hostClient.hostEvents({ signal })) {
    if (LIST_CHANGES.has(event.type)) {
      refreshLists(client)
    }

    yield event
  }

  if (!signal.aborted) {
    throw new HostStreamClosedError()
  }
}

export const getBotStatusQueryOpts = () => {
  return queryOptions({
    queryKey: ['host-status', 'bot'],
    queryFn: streamedQuery({
      streamFn: ({ signal, client }) => {
        return botEventsWhileOpen({ signal, client })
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
