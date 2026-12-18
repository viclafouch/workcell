import { z } from 'zod'
import { AsyncRetryer } from '@tanstack/pacer'

export type LogLine = (
  details: Record<string, unknown>,
  message: string
) => void

export type DatabaseLogger = { warn: LogLine; error: LogLine }

const CONNECT_RETRY = {
  baseWait: 500,
  jitter: 0.2
} as const

const REFUSED_CREDENTIALS_OR_DATABASE = /^(?:28|3D)[0-9A-Z]{3}$/u

export const COLD_START_CONNECTION_TIMEOUT_MS = 10_000

const errorCodeSchema = z.object({ code: z.string() })

export function readErrorCode(error: unknown) {
  return errorCodeSchema.safeParse(error).data?.code
}

export async function connectWithRetry<Connection>(
  open: () => Promise<Connection>,
  logger: DatabaseLogger
) {
  const connection = await new AsyncRetryer(
    async () => {
      try {
        return { opened: await open() }
      } catch (error) {
        if (
          Error.isError(error) &&
          REFUSED_CREDENTIALS_OR_DATABASE.test(readErrorCode(error) ?? '')
        ) {
          return { error }
        }

        throw error
      }
    },
    {
      ...CONNECT_RETRY,
      onRetry: (attempt, error) => {
        logger.warn(
          { attempt, code: readErrorCode(error) },
          'The database connection failed. Retrying.'
        )
      }
    }
  ).execute()

  if (!connection) {
    throw new Error('The database connection retry was aborted.')
  }

  if (connection.error !== undefined) {
    throw connection.error
  }

  return connection.opened
}
