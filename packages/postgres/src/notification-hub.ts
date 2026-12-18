import { setTimeout } from 'node:timers/promises'
import { Client } from 'pg'
import {
  COLD_START_CONNECTION_TIMEOUT_MS,
  connectWithRetry,
  readErrorCode,
  type DatabaseLogger
} from './connection.ts'

export type DatabaseNotice =
  | { kind: 'notification'; payload: string }
  | { kind: 'listening' }
  | { kind: 'reconnected' }

type NoticeListener = (notice: DatabaseNotice) => void

export const LOG_CHANNEL = 'harness_log'

const LISTEN_QUERY = `LISTEN ${LOG_CHANNEL}`

const LISTEN_RETRY_WAIT_MS = 10_000

export function createNotificationHub(
  directUrl: string,
  logger: DatabaseLogger
) {
  const listeners = new Set<NoticeListener>()
  let isClosed = false
  let isBehind = false
  let listening: ReturnType<typeof openClient> | null = null

  const deliver = (notice: DatabaseNotice) => {
    for (const listener of listeners) {
      listener(notice)
    }
  }

  const logFailure = (error: unknown) => {
    logger.error(
      { code: readErrorCode(error) },
      'The database listener failed.'
    )
  }

  const openClient = async () => {
    const client = await connectWithRetry(async () => {
      const candidate = new Client({
        connectionString: directUrl,
        enableChannelBinding: true,
        keepAlive: true,
        connectionTimeoutMillis: COLD_START_CONNECTION_TIMEOUT_MS
      })
      candidate.on('error', (error) => {
        logger.warn(
          { code: readErrorCode(error) },
          'The database listener lost its connection.'
        )
      })
      await candidate.connect()

      return candidate
    }, logger)
    const { promise: ended, resolve: end } = Promise.withResolvers<undefined>()
    client.once('end', end)
    client.on('notification', ({ payload }) => {
      if (payload !== undefined) {
        deliver({ kind: 'notification', payload })
      }
    })

    await client.query(LISTEN_QUERY)

    return { client, ended }
  }

  const ensureListening = async () => {
    if (!listening) {
      const started = openClient()
      listening = started
      void reconnectAfterEnd(started)
    }

    const opened = await listening

    if (isBehind) {
      isBehind = false
      deliver({ kind: 'reconnected' })
    }

    return opened
  }

  const reconnect = async () => {
    try {
      await ensureListening()
    } catch {
      isBehind = true
    }
  }

  const reconnectLater = async () => {
    await setTimeout(LISTEN_RETRY_WAIT_MS, undefined, { ref: false })

    if (!isClosed && !listening && listeners.size > 0) {
      await reconnect()
    }
  }

  const reconnectAfterEnd = async (started: ReturnType<typeof openClient>) => {
    let isStarted = false

    try {
      const { ended } = await started
      isStarted = true
      await ended
    } catch (error) {
      logFailure(error)
    }

    if (listening !== started) {
      return
    }

    listening = null

    if (listeners.size > 0) {
      isBehind = true
      await (isStarted ? reconnect() : reconnectLater())
    }
  }

  const announce = async (listener: NoticeListener) => {
    const opened = await ensureListening().catch(() => {
      return null
    })

    if (opened !== null && listeners.has(listener)) {
      listener({ kind: 'listening' })
    }
  }

  const stopListening = async () => {
    const stopped = listening
    listening = null

    if (!stopped) {
      return
    }

    try {
      const { client } = await stopped
      await client.end()
    } catch (error) {
      logFailure(error)
    }
  }

  return {
    listen: (listener: NoticeListener) => {
      listeners.add(listener)
      void announce(listener)

      return () => {
        listeners.delete(listener)

        if (listeners.size === 0) {
          void stopListening()
        }
      }
    },
    close: async () => {
      isClosed = true
      listeners.clear()
      await stopListening()
    }
  }
}
