import { z } from 'zod'
import { OwnershipLostError } from '@tanstack/ai-persistence'
import type { LogLine } from '#/connection.ts'
import type { Database, TransactionQuery } from '#/database.ts'
import type { LogListeners } from './log-listeners.ts'

export type LogStoreOptions = {
  database: Database
  logger: { info: LogLine; warn: LogLine }
}

export type LogStoreContext = LogStoreOptions & { listeners: LogListeners }

type OwnedLog = { logId: string; epoch: number }

const logRecordSchema = z.looseObject({ type: z.string() })

export function parseRecord(text: string) {
  return logRecordSchema.parse(JSON.parse(text))
}

export function loseOwnership(
  { logger }: Pick<LogStoreContext, 'logger'>,
  { logId, epoch }: OwnedLog
) {
  logger.warn({ logId, epoch }, 'The host lost the ownership of a log.')

  return new OwnershipLostError(logId, epoch)
}

export async function lockOwnedLog(
  context: LogStoreContext,
  query: TransactionQuery,
  owned: OwnedLog
) {
  const [row] = await query<{ head: number; first_seq: number }>(
    `SELECT head, first_seq FROM log_owner
     WHERE log_id = $1 AND epoch = $2 AND epoch > 0 AND NOT released
     FOR UPDATE`,
    [owned.logId, owned.epoch]
  )

  if (!row) {
    throw loseOwnership(context, owned)
  }

  return { head: row.head, firstSeq: row.first_seq }
}

export async function addOwnerRow(query: TransactionQuery, logId: string) {
  await query(
    'INSERT INTO log_owner (log_id) VALUES ($1) ON CONFLICT DO NOTHING',
    [logId]
  )
}
