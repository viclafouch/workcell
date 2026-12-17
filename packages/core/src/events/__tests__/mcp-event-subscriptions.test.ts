import { setupServer } from 'msw/node'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest'
import { SpanKind, trace } from '@opentelemetry/api'
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider
} from '@opentelemetry/sdk-trace'
import { createHarnessHost } from '@tanstack/ai-harness'
import { createEventIntake, type TakenEvent } from '#/events/event-intake.ts'
import { openMcpEventSubscriptions } from '#/events/mcp-event-subscriptions.ts'
import { acceptAllowedSenders } from '#/host/allowed-senders.ts'
import { createHarnessPersistence } from '#/store/harness-persistence.ts'
import {
  createMigratedDatabase,
  openTestDatabase
} from '#/testing/test-database.ts'
import { SILENT_HOST_LOGGER, TEST_STARTER } from '#/testing/test-doubles.ts'
import {
  createEventsServer,
  EVENTS_SERVER_TOKEN,
  EVENTS_SERVER_URL,
  LABELLED_EVENT,
  SENT_AT
} from './events-server.ts'

const CALLBACK_URL = new URL('http://127.0.0.1:4100')

const TOKEN_SECRET = 'EVENTS_TOKEN'

const NO_CONTENT = 204

const eventsServer = createEventsServer()

const network = setupServer(...eventsServer.handlers)

type EventBedParams = {
  take: (event: TakenEvent) => Promise<void>
  resync?: () => Promise<void>
  databaseUrl?: string
}

async function openEventBed({ take, resync, databaseUrl }: EventBedParams) {
  await using stack = new AsyncDisposableStack()
  const url = databaseUrl ?? (await createMigratedDatabase())
  const database = stack.use(openTestDatabase(url))
  const host = createHarnessHost({
    lifecycle: { closeIdleSessionsAfterMs: 0 },
    acceptInput: acceptAllowedSenders({ starterIds: [TEST_STARTER.id] }),
    persistence: createHarnessPersistence({
      database,
      logger: SILENT_HOST_LOGGER
    })
  })
  stack.defer(async () => {
    await host.close({ recoverable: true })
  })
  const intake = createEventIntake({
    host,
    triggers: { [LABELLED_EVENT]: take },
    logger: SILENT_HOST_LOGGER
  })
  const subscriptions = stack.use(
    await openMcpEventSubscriptions({
      servers: {
        tracker: {
          url: EVENTS_SERVER_URL,
          secretName: TOKEN_SECRET,
          events: [
            {
              name: LABELLED_EVENT,
              arguments: { team: 'ENG' },
              ...(resync && { resync })
            }
          ]
        }
      },
      secrets: { [TOKEN_SECRET]: EVENTS_SERVER_TOKEN },
      callbackUrl: CALLBACK_URL,
      database,
      intake,
      logger: SILENT_HOST_LOGGER
    })
  )
  await intake.resume()
  const opened = stack.move()

  return {
    route: subscriptions.route,
    listeningConnections: async () => {
      await using observer = openTestDatabase(url)
      const [row] = await observer.query<{ listening: number }>(
        'count the listening connections',
        "SELECT count(*)::int AS listening FROM pg_stat_activity WHERE datname = current_database() AND query LIKE 'LISTEN%'"
      )

      return row?.listening
    },
    [Symbol.asyncDispose]: async () => {
      await opened.disposeAsync()
    }
  }
}

async function deliverOnAHostThatStops(
  databaseUrl: string,
  event: Parameters<typeof eventsServer.eventDelivery>[0]
) {
  await using bed = await openEventBed({ databaseUrl, take: async () => {} })
  const delivery = await eventsServer.eventDelivery(event)
  await bed.route.fetch(delivery.clone())

  return delivery
}

describe('the MCP events of a server that ships them', () => {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })

    return () => {
      network.close()
    }
  })

  beforeEach(() => {
    eventsServer.reset()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(SENT_AT)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('subscribes with a callback on the host, and takes each event once by its id, with its data', async () => {
    const taken: TakenEvent[] = []
    await using bed = await openEventBed({
      take: async (event) => {
        taken.push(event)
      }
    })

    const first = await bed.route.fetch(
      await eventsServer.eventDelivery({
        eventId: 'event-1',
        data: { ticket: 'ENG-1' },
        cursor: 'cursor-1'
      })
    )
    const again = await bed.route.fetch(
      await eventsServer.eventDelivery({
        eventId: 'event-1',
        data: { ticket: 'ENG-1' },
        cursor: 'cursor-1'
      })
    )
    await bed.route.fetch(
      await eventsServer.eventDelivery({
        eventId: 'event-2',
        data: { ticket: 'ENG-2' },
        cursor: 'cursor-2'
      })
    )

    expect(eventsServer.subscribeCalls).toMatchObject([
      {
        name: LABELLED_EVENT,
        arguments: { team: 'ENG' },
        delivery: { mode: 'webhook' }
      }
    ])
    expect(
      eventsServer.subscribeCalls[0]?.delivery.url.startsWith(
        `${CALLBACK_URL.origin}${bed.route.path}/`
      )
    ).toBe(true)
    expect([first.status, again.status]).toStrictEqual([NO_CONTENT, NO_CONTENT])
    await expect
      .poll(() => {
        return taken.map(({ eventId, data }) => {
          return { eventId, data }
        })
      })
      .toStrictEqual([
        { eventId: 'event-1', data: { ticket: 'ENG-1' } },
        { eventId: 'event-2', data: { ticket: 'ENG-2' } }
      ])
  })

  it('reads its source again when the server reports events it could not deliver', async () => {
    let resyncs = 0
    await using bed = await openEventBed({
      take: async () => {},
      resync: async () => {
        resyncs += 1
      }
    })

    const gap = await bed.route.fetch(
      await eventsServer.gapDelivery('cursor-after-gap')
    )

    expect(gap.status).toBe(NO_CONTENT)
    await expect
      .poll(() => {
        return resyncs
      })
      .toBe(1)
  })

  it('reads its source again when the server answers the subscription with a truncated stream', async () => {
    let resyncs = 0
    eventsServer.truncateNextSubscribe()

    await using _bed = await openEventBed({
      take: async () => {},
      resync: async () => {
        resyncs += 1
      }
    })

    await expect
      .poll(() => {
        return resyncs
      })
      .toBe(1)
  })

  it('traces its requests through the OpenTelemetry of the host', async () => {
    const exporter = new InMemorySpanExporter()
    trace.setGlobalTracerProvider(
      new TracerProvider({
        spanProcessors: [new SimpleSpanProcessor({ exporter })]
      })
    )

    try {
      await using _bed = await openEventBed({ take: async () => {} })

      expect(
        exporter.getFinishedSpans().map(({ kind }) => {
          return kind
        })
      ).toContain(SpanKind.CLIENT)
    } finally {
      trace.disable()
    }
  })

  it('takes nothing again, after a host restart, for an event it took before', async () => {
    const databaseUrl = await createMigratedDatabase()
    const takenAfterRestart: string[] = []
    const taken = await deliverOnAHostThatStops(databaseUrl, {
      eventId: 'event-1',
      data: { ticket: 'ENG-1' }
    })
    await using restarted = await openEventBed({
      databaseUrl,
      take: async ({ eventId }) => {
        takenAfterRestart.push(eventId)
      }
    })
    const again = await restarted.route.fetch(taken)
    await restarted.route.fetch(
      await eventsServer.eventDelivery({
        eventId: 'event-2',
        data: { ticket: 'ENG-2' }
      })
    )

    expect(again.status).toBe(NO_CONTENT)
    expect(takenAfterRestart).toStrictEqual(['event-2'])
  })

  it('renews its subscription after a host restart, from the cursor of the last event, under the same callback', async () => {
    const databaseUrl = await createMigratedDatabase()

    {
      await using bed = await openEventBed({
        databaseUrl,
        take: async () => {}
      })
      await bed.route.fetch(
        await eventsServer.eventDelivery({
          eventId: 'event-1',
          data: { ticket: 'ENG-1' },
          cursor: 'cursor-1'
        })
      )
    }
    await using _restarted = await openEventBed({
      databaseUrl,
      take: async () => {}
    })

    const [first, renewed] = eventsServer.subscribeCalls

    expect(eventsServer.subscribeCalls).toHaveLength(2)
    expect(renewed).toMatchObject({
      delivery: { url: first?.delivery.url, secret: first?.delivery.secret },
      cursor: 'cursor-1'
    })
  })

  it('holds no database connection open while it waits for the next event', async () => {
    const taken: string[] = []
    await using bed = await openEventBed({
      take: async ({ eventId }) => {
        taken.push(eventId)
      }
    })

    await bed.route.fetch(
      await eventsServer.eventDelivery({
        eventId: 'event-1',
        data: { ticket: 'ENG-1' }
      })
    )

    await expect
      .poll(() => {
        return taken
      })
      .toStrictEqual(['event-1'])
    await expect.poll(bed.listeningConnections).toBe(0)
  })

  it('answers the server before a slow trigger ends, and the trigger still runs to its end', async () => {
    const release = Promise.withResolvers<null>()
    const taken: string[] = []
    await using bed = await openEventBed({
      take: async ({ eventId }) => {
        await release.promise
        taken.push(eventId)
      }
    })

    const answer = await bed.route.fetch(
      await eventsServer.eventDelivery({
        eventId: 'event-1',
        data: { ticket: 'ENG-1' }
      })
    )
    release.resolve(null)

    expect(answer.status).toBe(NO_CONTENT)
    await expect
      .poll(() => {
        return taken
      })
      .toStrictEqual(['event-1'])
  })

  it('answers the server once a trigger fails, and runs the next event', async () => {
    const taken: string[] = []
    const outcomes = new Map([
      [
        'event-1',
        () => {
          throw new Error('The tracker is down.')
        }
      ],
      [
        'event-2',
        () => {
          taken.push('event-2')
        }
      ]
    ])
    await using bed = await openEventBed({
      take: async ({ eventId }) => {
        outcomes.get(eventId)?.()
      }
    })

    const failed = await bed.route.fetch(
      await eventsServer.eventDelivery({
        eventId: 'event-1',
        data: { ticket: 'ENG-1' }
      })
    )
    await bed.route.fetch(
      await eventsServer.eventDelivery({
        eventId: 'event-2',
        data: { ticket: 'ENG-2' }
      })
    )

    expect(failed.status).toBe(NO_CONTENT)
    expect(taken).toStrictEqual(['event-2'])
  })
})
