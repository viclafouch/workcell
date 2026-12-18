import {
  LogConflictError,
  LogTruncatedError,
  NO_OWNER_EPOCH,
  type LogStore
} from '@tanstack/ai-persistence'
import {
  loseOwnership,
  parseRecord,
  type LogStoreContext
} from './log-context.ts'

const EMPTY_LOG_HEAD = 0

const APPEND_QUERY = `WITH owner AS (
  SELECT FROM log_owner WHERE log_id = $1
),
pending AS (
  SELECT input_id FROM log_offers
  WHERE log_id = $1 AND input_id = ANY($5::text[]) AND NOT consumed
  FOR UPDATE
),
moved AS (
  INSERT INTO log_owner (log_id, head)
  SELECT $1, $3::bigint + $4::bigint - 1
  WHERE (SELECT count(*) FROM pending) = cardinality($5::text[])
    AND (EXISTS (SELECT FROM owner) OR ($2::bigint = $9::bigint AND $3::bigint = 1))
  ON CONFLICT (log_id) DO UPDATE SET head = EXCLUDED.head
  WHERE log_owner.epoch = $2::bigint
    AND NOT log_owner.released
    AND log_owner.head = $3::bigint - 1
  RETURNING head
),
inserted AS (
  INSERT INTO log_records (log_id, seq, record)
  SELECT $1, $3::bigint + position - 1, record
  FROM moved CROSS JOIN unnest($6::text[]) WITH ORDINALITY AS batch(record, position)
),
consumed AS (
  UPDATE log_offers SET consumed = TRUE
  WHERE log_id = $1 AND input_id IN (SELECT input_id FROM pending)
    AND EXISTS (SELECT FROM moved)
),
notified AS (
  SELECT pg_notify($7, $8) FROM moved
)
SELECT count(*) AS moved FROM notified`

const APPEND_STATE_QUERY = `SELECT
  (SELECT epoch FROM log_owner WHERE log_id = $1) AS epoch,
  (SELECT released FROM log_owner WHERE log_id = $1) AS released,
  (SELECT head FROM log_owner WHERE log_id = $1) AS head,
  (SELECT count(*) FROM log_offers
   WHERE log_id = $1 AND input_id = ANY($2::text[]) AND NOT consumed) AS pending`

type AppendState = {
  epoch: number | null
  released: boolean | null
  head: number | null
  pending: number
}

type AppendBatch = Parameters<LogStore['append']>[0]

type PendingAppend = AppendBatch & { pendingIds: string[] }

function appendRefusal(
  context: LogStoreContext,
  { logId, epoch, seq, consumes, pendingIds }: PendingAppend,
  state: AppendState | undefined
) {
  const ownerEpoch = state?.epoch ?? null
  const isFenced =
    ownerEpoch === null
      ? epoch !== NO_OWNER_EPOCH
      : ownerEpoch !== epoch || state?.released === true

  if (isFenced) {
    return loseOwnership(context, { logId, epoch })
  }

  if ((state?.head ?? EMPTY_LOG_HEAD) !== seq - 1) {
    return new LogConflictError(logId, seq)
  }

  if ((state?.pending ?? 0) < pendingIds.length) {
    return new TypeError(
      `An input of ${JSON.stringify(consumes)} is not a pending offer of log ${JSON.stringify(logId)}.`
    )
  }

  return null
}

export function recordMethods(context: LogStoreContext) {
  const { database, listeners } = context

  const readRefusal = async (append: PendingAppend) => {
    const [state] = await database.query<AppendState>(
      'read the state of a refused append',
      APPEND_STATE_QUERY,
      [append.logId, append.pendingIds]
    )

    return appendRefusal(context, append, state)
  }

  const serializeRecords = async (append: PendingAppend) => {
    try {
      return append.records.map((record) => {
        return JSON.stringify(record)
      })
    } catch (error) {
      const refusal = await readRefusal(append)

      if (refusal) {
        throw refusal
      }

      throw error
    }
  }

  return {
    append: async ({ consumes = [], ...batch }: AppendBatch) => {
      if (batch.records.length === 0 && consumes.length === 0) {
        return
      }

      const append = {
        ...batch,
        consumes,
        pendingIds: [...new Set(consumes)]
      }
      await listeners.writeLocally(append.logId, async () => {
        const texts = await serializeRecords(append)
        const { channel, payload } = listeners.notificationOf(append.logId)
        const [outcome] = await database.query<{ moved: number }>(
          'append to a log',
          APPEND_QUERY,
          [
            append.logId,
            append.epoch,
            append.seq,
            append.records.length,
            append.pendingIds,
            texts,
            channel,
            payload,
            NO_OWNER_EPOCH
          ]
        )

        if (!outcome?.moved) {
          throw (
            (await readRefusal(append)) ??
            new LogConflictError(append.logId, append.seq)
          )
        }

        listeners.call(append.logId)
      })
    },
    read: async ({
      logId,
      after = 0,
      limit
    }: Parameters<LogStore['read']>[0]) => {
      const rows = await database.query<{
        first_seq: number
        seq: number | null
        record: string | null
      }>(
        'read a log',
        `SELECT kept.first_seq, records.seq, records.record
         FROM (
           SELECT COALESCE((SELECT first_seq FROM log_owner WHERE log_id = $1), 1) AS first_seq
         ) AS kept
         LEFT JOIN LATERAL (
           SELECT seq, record FROM log_records
           WHERE log_id = $1 AND seq > $2
           ORDER BY seq
           LIMIT $3
         ) AS records ON TRUE`,
        [logId, after, limit ?? null]
      )
      const firstSeq = rows[0]?.first_seq ?? 1

      if (after < firstSeq - 1) {
        throw new LogTruncatedError(logId, firstSeq)
      }

      return rows.flatMap(({ seq, record }) => {
        return seq === null || record === null
          ? []
          : [{ seq, record: parseRecord(record) }]
      })
    }
  }
}
