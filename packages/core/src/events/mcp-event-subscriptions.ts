import { isDeepStrictEqual } from 'node:util'
import { createMCPClient, type JSONObject } from '@tanstack/ai-mcp'
import {
  createMCPEventWebhook,
  type MCPEvents,
  type MCPEventStore,
  type MCPEventSubscribeResult
} from '@tanstack/ai-mcp/events'
import { createMcpEventStore, type Database } from '@workcell/postgres'
import { toSdkLogger, type LeveledLog } from '#/host/tanstack-logger.ts'
import { authorizedHeaders } from '#/mcp/mcp-servers.ts'
import type { EventIntake } from './event-intake.ts'

export const MCP_EVENTS_PATH = '/events/mcp'

const RENEW_AHEAD_MS = 300_000

const RETRY_AFTER_FAILURE_MS = 60_000

type McpEventSubscriber = {
  name: string
  arguments?: JSONObject
  resync?: () => Promise<void>
}

type McpEventServer = {
  url: string
  secretName?: string
  events: readonly McpEventSubscriber[]
}

export type McpEventServers = Readonly<Record<string, McpEventServer>>

type OpenMcpEventSubscriptionsParams = {
  servers: McpEventServers
  secrets: Readonly<Record<string, string>>
  callbackUrl: URL
  database: Database
  intake: EventIntake
  logger: LeveledLog
}

type Subscribed = {
  server: string
  callback: string
  subscriber: McpEventSubscriber
}

function callbackOf(callbackUrl: URL, server: string, event: string) {
  return new URL(
    `${MCP_EVENTS_PATH}/${encodeURIComponent(server)}/${encodeURIComponent(event)}`,
    callbackUrl
  ).href
}

function callbackWithoutKey(url: string) {
  const callback = new URL(url)
  callback.search = ''

  return callback.href
}

async function storedSubscriptionOf(
  store: MCPEventStore,
  { callback, subscriber }: Subscribed
) {
  for await (const record of store.list?.() ?? []) {
    if (
      callbackWithoutKey(record.delivery.url) === callback &&
      isDeepStrictEqual(record.arguments, subscriber.arguments ?? {})
    ) {
      return record
    }
  }

  return null
}

export async function openMcpEventSubscriptions({
  servers,
  secrets,
  callbackUrl,
  database,
  intake,
  logger
}: OpenMcpEventSubscriptionsParams) {
  await using stack = new AsyncDisposableStack()
  const store = createMcpEventStore(database)
  const timers = new Set<NodeJS.Timeout>()
  stack.defer(() => {
    for (const timer of timers) {
      clearTimeout(timer)
    }
  })
  const byKey = new Map<string, Subscribed>()

  const clients = new Map<string, MCPEvents>(
    await Promise.all(
      Object.entries(servers).map(async ([server, { url, secretName }]) => {
        const client = await createMCPClient({
          transport: {
            type: 'http',
            url,
            headers: authorizedHeaders({ server, secretName, secrets })
          },
          clientOptions: { logger: toSdkLogger(logger), openTelemetry: true },
          experimental_events: { store }
        })
        stack.defer(async () => {
          await client.close()
        })

        return [server, client.experimental_events] as const
      })
    )
  )

  const eventsOf = (server: string) => {
    const events = clients.get(server)

    if (events === undefined) {
      throw new Error(`The MCP server ${server} has no events client.`)
    }

    return events
  }

  const resyncOf = async ({ server, subscriber }: Subscribed) => {
    try {
      await subscriber.resync?.()
    } catch (error) {
      logger.error(
        { server, event: subscriber.name, error },
        'events missed and not read again: the next start reads them'
      )
    }
  }

  const keep = (subscribed: Subscribed, result: MCPEventSubscribeResult) => {
    byKey.set(result.key, subscribed)

    if (result.truncated) {
      void resyncOf(subscribed)
    }

    if (result.refreshBefore === null) {
      return
    }

    renewAt(subscribed, result.key, Date.parse(result.refreshBefore))
  }

  const renew = async (subscribed: Subscribed, key: string) => {
    try {
      keep(subscribed, await eventsOf(subscribed.server).refresh({ key }))
    } catch (error) {
      logger.error(
        { server: subscribed.server, event: subscribed.subscriber.name, error },
        'subscription not renewed: the host tries again in a minute'
      )
      renewAt(subscribed, key, Date.now() + RETRY_AFTER_FAILURE_MS)
    }
  }

  const renewAt = (subscribed: Subscribed, key: string, due: number) => {
    const timer = setTimeout(
      () => {
        timers.delete(timer)
        void renew(subscribed, key)
      },
      Math.max(0, due - RENEW_AHEAD_MS - Date.now())
    )
    timer.unref()
    timers.add(timer)
  }

  const subscriptionOf = async (subscribed: Subscribed) => {
    const events = eventsOf(subscribed.server)
    const stored = await storedSubscriptionOf(store, subscribed)

    if (stored?.status === 'active') {
      return events.refresh({ key: stored.key })
    }

    if (stored !== null) {
      await store.delete(stored.key)
    }

    const { name, arguments: eventArguments } = subscribed.subscriber

    return events.subscribe({
      name,
      arguments: eventArguments,
      delivery: {
        mode: 'webhook',
        url: subscribed.callback,
        allowInsecureLocalhost: callbackUrl.protocol === 'http:'
      }
    })
  }

  const webhook = createMCPEventWebhook({
    store,
    onEvent: async ({ event }) => {
      await intake.take(event)
    },
    onGap: async ({ subscription }) => {
      const subscribed = byKey.get(subscription.key)

      if (subscribed === undefined) {
        throw new Error('The host has not renewed this subscription yet.')
      }

      void resyncOf(subscribed)
    },
    onError: (error) => {
      logger.error(
        { stage: error.stage, subscriptionKey: error.subscriptionKey, error },
        'MCP event delivery refused'
      )
    }
  })
  const subscribe = async () => {
    await Promise.all(
      Object.entries(servers).flatMap(([server, { events }]) => {
        return events.map(async (subscriber) => {
          const subscribed = {
            server,
            callback: callbackOf(callbackUrl, server, subscriber.name),
            subscriber
          }
          keep(subscribed, await subscriptionOf(subscribed))
          logger.info(
            { server, event: subscriber.name },
            'subscribed to MCP events'
          )
        })
      })
    )
  }

  const opened = stack.move()

  return {
    route: { path: MCP_EVENTS_PATH, fetch: webhook },
    subscribe,
    [Symbol.asyncDispose]: async () => {
      await opened.disposeAsync()
    }
  }
}
