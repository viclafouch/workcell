import { once } from 'node:events'
import type { IncomingMessage } from 'node:http'
import type { Writable } from 'node:stream'
import {
  longestPlaceholderLength,
  secretCarriedIn,
  type SandboxEgress
} from './egress-policy.ts'

const INSPECTED_BODY_BYTES = 1_048_576

type RelayBodyParams = {
  request: IncomingMessage
  egress: SandboxEgress
  sendStreamed: () => Writable
  sendWhole: (body: Buffer) => void
}

type HeldBody = {
  chunks: Buffer[]
  bytes: number
  upstream: Writable | null
}

function lastCharacters(text: string, count: number) {
  return text.slice(Math.max(0, text.length - count))
}

async function passOn(
  body: HeldBody,
  chunk: Buffer,
  sendStreamed: () => Writable
) {
  if (body.upstream !== null) {
    if (!body.upstream.write(chunk)) {
      const settled = new AbortController()
      const { signal } = settled

      await Promise.race([
        once(body.upstream, 'drain', { signal }),
        once(body.upstream, 'close', { signal })
      ]).finally(() => {
        settled.abort()
      })
    }

    return
  }

  body.chunks.push(chunk)
  body.bytes += chunk.length

  if (body.bytes > INSPECTED_BODY_BYTES) {
    body.upstream = sendStreamed()
    body.upstream.write(Buffer.concat(body.chunks.splice(0)))
  }
}

export async function relayBody({
  request,
  egress,
  sendStreamed,
  sendWhole
}: RelayBodyParams) {
  const overlap = longestPlaceholderLength(egress) - 1
  const body: HeldBody = { chunks: [], bytes: 0, upstream: null }
  let tail = ''

  try {
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk)) {
        continue
      }

      const scanned = tail + chunk.toString('latin1')
      const carriedSecret = secretCarriedIn(egress, scanned)

      if (carriedSecret !== undefined) {
        body.upstream?.destroy()

        return carriedSecret
      }

      tail = lastCharacters(scanned, overlap)
      await passOn(body, chunk, sendStreamed)
    }
  } catch (error) {
    body.upstream?.destroy()
    throw error
  }

  if (body.upstream === null) {
    sendWhole(Buffer.concat(body.chunks))
  } else {
    body.upstream.end()
  }

  return null
}
