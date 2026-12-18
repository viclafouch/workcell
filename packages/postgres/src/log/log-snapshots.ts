import type { LogStore } from '@tanstack/ai-persistence'
import {
  addOwnerRow,
  lockOwnedLog,
  type LogStoreContext
} from './log-context.ts'

export function snapshotMethods(context: LogStoreContext) {
  const { database, listeners } = context

  return {
    getSnapshot: async ({ logId }: Parameters<LogStore['getSnapshot']>[0]) => {
      const [snapshot] = await database.query<{
        seq: number
        version: string
        state: string
      }>(
        'read a log snapshot',
        'SELECT seq, version, state FROM log_snapshots WHERE log_id = $1',
        [logId]
      )

      if (!snapshot) {
        return null
      }

      const state: unknown = JSON.parse(snapshot.state)

      return { seq: snapshot.seq, version: snapshot.version, state }
    },
    putSnapshot: async ({
      logId,
      epoch,
      seq,
      version,
      state
    }: Parameters<LogStore['putSnapshot']>[0]) => {
      await database.transaction('save a log snapshot', async (query) => {
        const { head, firstSeq } = await lockOwnedLog(context, query, {
          logId,
          epoch
        })

        if (seq > head) {
          throw new RangeError(
            `Snapshot position ${seq} is after the last position ${head} of log ${JSON.stringify(logId)}.`
          )
        }

        if (seq < firstSeq - 1) {
          throw new RangeError(
            `Snapshot position ${seq} is before position ${firstSeq - 1} of log ${JSON.stringify(logId)}. The log dropped the records before ${firstSeq}.`
          )
        }

        await query(
          `INSERT INTO log_snapshots (log_id, seq, version, state)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (log_id) DO UPDATE
           SET seq = EXCLUDED.seq, version = EXCLUDED.version, state = EXCLUDED.state`,
          [logId, seq, version, JSON.stringify(state)]
        )
      })
    },
    truncate: async ({
      logId,
      epoch,
      beforeSeq
    }: Parameters<LogStore['truncate']>[0]) => {
      await database.transaction('truncate a log', async (query) => {
        const { firstSeq } = await lockOwnedLog(context, query, {
          logId,
          epoch
        })
        const [snapshot] = await query<{ seq: number }>(
          'SELECT seq FROM log_snapshots WHERE log_id = $1',
          [logId]
        )

        if (!snapshot || snapshot.seq < beforeSeq - 1) {
          throw new RangeError(
            `Log ${JSON.stringify(logId)} has no snapshot at position ${beforeSeq - 1} or later, so it keeps the records before ${beforeSeq}.`
          )
        }

        if (beforeSeq <= firstSeq) {
          return
        }

        await query('DELETE FROM log_records WHERE log_id = $1 AND seq < $2', [
          logId,
          beforeSeq
        ])
        await query('UPDATE log_owner SET first_seq = $2 WHERE log_id = $1', [
          logId,
          beforeSeq
        ])
      })
    },
    deleteLog: async ({ logId }: Parameters<LogStore['deleteLog']>[0]) => {
      await listeners.writeLocally(logId, async () => {
        await database.transaction('delete a log', async (query) => {
          await addOwnerRow(query, logId)
          await query(
            `UPDATE log_owner
             SET head = 0, first_seq = 1, released = TRUE, deleted = TRUE,
               wake_at = NULL, affinity = NULL
             WHERE log_id = $1`,
            [logId]
          )
          await query('DELETE FROM log_records WHERE log_id = $1', [logId])
          await query('DELETE FROM log_offers WHERE log_id = $1', [logId])
          await query('DELETE FROM log_snapshots WHERE log_id = $1', [logId])
          await listeners.notify(query, logId)
        })
        context.logger.info({ logId }, 'The host deleted a log.')
        listeners.call(logId)
      })
    }
  }
}
