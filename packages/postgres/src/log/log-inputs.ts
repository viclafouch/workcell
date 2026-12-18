import type { LogStore } from '@tanstack/ai-persistence'
import {
  addOwnerRow,
  parseRecord,
  type LogStoreContext
} from './log-context.ts'

export function inputLaneMethods({ database, listeners }: LogStoreContext) {
  return {
    offerInput: async ({
      logId,
      harness,
      inputId,
      record
    }: Parameters<LogStore['offerInput']>[0]) => {
      const encoded = JSON.stringify(record)

      return listeners.writeLocally(logId, async () => {
        const result = await database.transaction(
          'offer an input',
          async (query) => {
            await addOwnerRow(query, logId)
            const [owner] = await query<{ deleted: boolean }>(
              'SELECT deleted FROM log_owner WHERE log_id = $1 FOR SHARE',
              [logId]
            )

            if (owner?.deleted) {
              return 'deleted'
            }

            const offered = await query(
              `INSERT INTO log_offers (log_id, input_id, harness, record)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (log_id, input_id) DO NOTHING
               RETURNING id`,
              [logId, inputId, harness, encoded]
            )

            if (offered.length === 0) {
              const [previous] = await query<{ record: string }>(
                'SELECT record FROM log_offers WHERE log_id = $1 AND input_id = $2',
                [logId, inputId]
              )

              return previous?.record === encoded ? 'duplicate' : 'conflict'
            }

            await listeners.notify(query, logId)

            return 'offered'
          }
        )

        if (result === 'offered') {
          listeners.call(logId)
        }

        return result
      })
    },
    listOfferedInputs: async ({
      logId
    }: Parameters<LogStore['listOfferedInputs']>[0]) => {
      const rows = await database.query<{
        input_id: string
        record: string
        offered_at: number
      }>(
        'list the offered inputs',
        `SELECT input_id, record,
           floor(extract(epoch FROM offered_at) * 1000)::bigint AS offered_at
         FROM log_offers
         WHERE log_id = $1 AND NOT consumed
         ORDER BY id`,
        [logId]
      )

      return rows.map((row) => {
        return {
          inputId: row.input_id,
          record: parseRecord(row.record),
          offeredAt: row.offered_at
        }
      })
    }
  }
}
