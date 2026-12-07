import { randomUUIDv7 } from 'node:crypto'
import { http } from 'msw/http'
import { z } from 'zod'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import {
  MCP_EVENTS_EXTENSION,
  signMCPEventPayload
} from '@tanstack/ai-mcp/events'

export const EVENTS_SERVER_URL = 'https://mcp.events.test/mcp'

export const EVENTS_SERVER_TOKEN = 'events-server-token'

export const LABELLED_EVENT = 'ticket.labelled'

const LEASE_MS = 3_600_000

const MS_PER_SECOND = 1000

export const SENT_AT = Date.parse('2026-12-07T10:00:00Z')

const passThrough = {
  '~standard': {
    version: 1 as const,
    vendor: 'workcell-test',
    validate: (value: unknown) => {
      return { value }
    }
  }
}

const subscribeParamsSchema = z.object({
  name: z.string(),
  arguments: z.record(z.string(), z.unknown()).optional(),
  delivery: z.object({
    mode: z.literal('webhook'),
    url: z.string(),
    secret: z.string()
  }),
  cursor: z.string().nullable().optional()
})

type SubscribeParams = z.infer<typeof subscribeParamsSchema>

type Subscription = SubscribeParams & { id: string }

type EmittedEvent = {
  eventId: string
  data: Record<string, unknown>
  cursor?: string
}

export function createEventsServer() {
  const subscriptions = new Map<string, Subscription>()
  const subscribeCalls: SubscribeParams[] = []
  let isTruncatingNext = false

  const serverOf = () => {
    const server = new McpServer(
      { name: 'test-events', version: '1.0.0' },
      { capabilities: { extensions: { [MCP_EVENTS_EXTENSION]: {} } } }
    )
    server.server.setRequestHandler(
      'events/list',
      { params: passThrough },
      async () => {
        return {
          events: [
            {
              name: LABELLED_EVENT,
              delivery: ['webhook'],
              inputSchema: { type: 'object' },
              payloadSchema: { type: 'object' }
            }
          ]
        }
      }
    )
    server.server.setRequestHandler(
      'events/subscribe',
      { params: passThrough },
      async (sent) => {
        const params = subscribeParamsSchema.parse(sent)
        subscribeCalls.push(params)
        const known = subscriptions.values().find(({ delivery }) => {
          return delivery.url === params.delivery.url
        })
        const id = known?.id ?? randomUUIDv7()
        subscriptions.set(id, { ...params, id })
        const truncated = isTruncatingNext
        isTruncatingNext = false

        return {
          id,
          refreshBefore: new Date(SENT_AT + LEASE_MS).toISOString(),
          cursor: params.cursor ?? null,
          truncated
        }
      }
    )
    server.server.setRequestHandler(
      'events/unsubscribe',
      { params: passThrough },
      async () => {
        return {}
      }
    )

    return server
  }

  const handler = createMcpHandler(serverOf)

  const deliver = async (body: object) => {
    const subscription = subscriptions.values().next().value

    if (subscription === undefined) {
      throw new Error('The test events server has no subscription.')
    }

    const bytes = new TextEncoder().encode(JSON.stringify(body))
    const messageId = randomUUIDv7()
    const timestamp = Math.floor(SENT_AT / MS_PER_SECOND)

    return new Request(subscription.delivery.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'webhook-id': messageId,
        'webhook-timestamp': String(timestamp),
        'webhook-signature': await signMCPEventPayload({
          secret: subscription.delivery.secret,
          messageId,
          timestamp,
          body: bytes
        }),
        'x-mcp-subscription-id': subscription.id
      },
      body: bytes
    })
  }

  return {
    subscribeCalls,
    reset: () => {
      subscriptions.clear()
      subscribeCalls.length = 0
      isTruncatingNext = false
    },
    truncateNextSubscribe: () => {
      isTruncatingNext = true
    },
    handlers: [
      http.all(EVENTS_SERVER_URL, ({ request }) => {
        if (
          request.headers.get('authorization') !==
          `Bearer ${EVENTS_SERVER_TOKEN}`
        ) {
          return new Response(null, { status: 401 })
        }

        return handler.fetch(request)
      })
    ],
    eventDelivery: ({ eventId, data, cursor }: EmittedEvent) => {
      return deliver({
        eventId,
        name: LABELLED_EVENT,
        timestamp: new Date(SENT_AT).toISOString(),
        data,
        ...(cursor === undefined ? {} : { cursor })
      })
    },
    gapDelivery: (cursor: string) => {
      return deliver({ type: 'gap', cursor })
    }
  }
}
