import { describe, expect, it } from 'vitest'
import { webhookBridgeRoute } from '#/events/webhook-bridge.ts'

const CHUNK_BYTES = 1_048_576

const CHUNKS_PAST_THE_LIMIT = 26

const NO_CONTENT = 204

const CONTENT_TOO_LARGE = 413

function delivery(chunks: number) {
  return new Request('https://host.example.com/webhooks/tracker', {
    method: 'POST',
    body: ReadableStream.from(
      Array.from({ length: chunks }, () => {
        return new Uint8Array(CHUNK_BYTES)
      })
    ),
    duplex: 'half'
  })
}

describe('the route of a webhook bridge', () => {
  it('refuses a delivery past its limit that declares no length, on any server, and reads one under it', async () => {
    const { fetch } = webhookBridgeRoute({
      bridge: {
        path: '/webhooks/tracker',
        isSigned: () => {
          return true
        },
        eventOf: () => {}
      },
      intake: {
        take: async () => {
          throw new Error('The delivery holds no event to take.')
        }
      },
      logger: { error: () => {} }
    })
    const [small, large] = await Promise.all([
      fetch(delivery(1)),
      fetch(delivery(CHUNKS_PAST_THE_LIMIT))
    ])

    expect(small.status).toBe(NO_CONTENT)
    expect(large.status).toBe(CONTENT_TOO_LARGE)
  })
})
