import {
  NO_OWNER_EPOCH,
  type LogStore,
  type OrphanedLog
} from '@tanstack/ai-persistence'
import {
  addOwnerRow,
  loseOwnership,
  type LogStoreContext
} from './log-context.ts'

function assertMs(name: string, value: number, { allowZero = false } = {}) {
  const isValid = allowZero ? value >= 0 : value > 0

  if (!isValid) {
    throw new RangeError(
      `${name} must be ${allowZero ? '0 or more' : 'more than 0'}, got ${value}.`
    )
  }
}

export function ownershipMethods(context: LogStoreContext) {
  const { database, logger } = context

  return {
    acquireOwnership: async ({
      logId,
      harness,
      ownerId,
      ttlMs,
      affinity
    }: Parameters<LogStore['acquireOwnership']>[0]) => {
      assertMs('ttlMs', ttlMs)

      const acquired = await database.transaction(
        'acquire a log',
        async (query) => {
          await addOwnerRow(query, logId)
          const [current] = await query<{
            epoch: number
            owner_id: string | null
            released: boolean
            live: boolean
            pinned_elsewhere: boolean
          }>(
            `SELECT epoch, owner_id, released,
               epoch > 0 AND NOT released AND expires_at > now() AS live,
               affinity IS NOT NULL AND affinity IS DISTINCT FROM $2 AND EXISTS (
                 SELECT 1 FROM log_hosts WHERE host_id = affinity AND expires_at > now()
               ) AS pinned_elsewhere
             FROM log_owner WHERE log_id = $1
             FOR UPDATE`,
            [logId, affinity ?? null]
          )

          if (!current) {
            throw new Error(`The owner row of log ${logId} is missing.`)
          }

          const isHeldByOther = current.live && current.owner_id !== ownerId

          if (isHeldByOther || current.pinned_elsewhere) {
            return null
          }

          if (current.live) {
            await query(
              `UPDATE log_owner SET expires_at = now() + $2 * interval '1 millisecond'
               WHERE log_id = $1`,
              [logId, ttlMs]
            )

            return {
              epoch: current.epoch,
              expired: false,
              isNew: false
            }
          }

          const epoch = current.epoch + 1
          await query(
            `UPDATE log_owner
             SET epoch = $5, owner_id = $2, harness = $3,
               expires_at = now() + $4 * interval '1 millisecond',
               released = FALSE, deleted = FALSE, wake_at = NULL
             WHERE log_id = $1`,
            [logId, ownerId, harness, ttlMs, epoch]
          )
          const isExpired =
            current.epoch > NO_OWNER_EPOCH &&
            !current.released &&
            current.owner_id !== ownerId

          return { epoch, expired: isExpired, isNew: true }
        }
      )

      if (acquired === null) {
        return null
      }

      const { epoch, expired, isNew } = acquired

      if (isNew) {
        logger.info({ logId, epoch, expired }, 'The host acquired a log.')
      }

      return expired ? { epoch, expired: true } : { epoch }
    },
    renewOwnership: async ({
      logId,
      ownerId,
      epoch,
      ttlMs
    }: Parameters<LogStore['renewOwnership']>[0]) => {
      assertMs('ttlMs', ttlMs)
      const renewed = await database.query(
        'renew a log',
        `UPDATE log_owner SET expires_at = now() + $4 * interval '1 millisecond'
         WHERE log_id = $1 AND owner_id = $2 AND epoch = $3 AND NOT released
         RETURNING log_id`,
        [logId, ownerId, epoch, ttlMs]
      )

      const isRenewed = renewed.length > 0

      if (!isRenewed) {
        loseOwnership(context, { logId, epoch })
      }

      return isRenewed
    },
    releaseOwnership: async ({
      logId,
      ownerId,
      epoch,
      wakeInMs
    }: Parameters<LogStore['releaseOwnership']>[0]) => {
      if (wakeInMs !== undefined) {
        assertMs('wakeInMs', wakeInMs, { allowZero: true })
      }

      const released = await database.query(
        'release a log',
        `UPDATE log_owner
         SET released = TRUE,
           wake_at = CASE WHEN $4::bigint IS NULL THEN wake_at
             ELSE now() + $4::bigint * interval '1 millisecond' END
         WHERE log_id = $1 AND owner_id = $2 AND epoch = $3 AND NOT released
         RETURNING log_id`,
        [logId, ownerId, epoch, wakeInMs ?? null]
      )

      if (released.length > 0) {
        logger.info({ logId, epoch, wakeInMs }, 'The host released a log.')
      }
    },
    pinToWorkers: async ({
      logId,
      epoch,
      affinity
    }: Parameters<LogStore['pinToWorkers']>[0]) => {
      const pinned = await database.query(
        'pin a log',
        `UPDATE log_owner SET affinity = $3
         WHERE log_id = $1 AND epoch = $2 AND epoch > 0 AND NOT released
         RETURNING log_id`,
        [logId, epoch, affinity]
      )

      if (pinned.length === 0) {
        throw loseOwnership(context, { logId, epoch })
      }
    },
    markHostAlive: async ({
      hostId,
      ttlMs
    }: Parameters<LogStore['markHostAlive']>[0]) => {
      assertMs('ttlMs', ttlMs)
      await database.query(
        'mark a host alive',
        `INSERT INTO log_hosts (host_id, expires_at)
         VALUES ($1, now() + $2 * interval '1 millisecond')
         ON CONFLICT (host_id) DO UPDATE SET expires_at = EXCLUDED.expires_at`,
        [hostId, ttlMs]
      )
    },
    listLogsWithoutOwner: async ({
      limit,
      harnesses,
      affinity
    }: Parameters<LogStore['listLogsWithoutOwner']>[0]) => {
      return database.query<OrphanedLog>(
        'list the logs without an owner',
        `WITH due AS (
           SELECT log_id, harness, 'expired' AS reason, expires_at AS due_at
           FROM log_owner
           WHERE epoch > 0 AND NOT released AND expires_at <= now()
           UNION ALL
           SELECT pending.log_id,
             COALESCE(o.harness, (
               SELECT harness FROM log_offers
               WHERE log_id = pending.log_id
               ORDER BY id LIMIT 1
             )),
             'offered', pending.offered_at
           FROM (
             SELECT DISTINCT ON (log_id) log_id, offered_at
             FROM log_offers
             WHERE NOT consumed
             ORDER BY log_id, id
           ) AS pending
           JOIN log_owner AS o USING (log_id)
           WHERE NOT (o.epoch > 0 AND NOT o.released)
           UNION ALL
           SELECT o.log_id, o.harness, 'wake', o.wake_at
           FROM log_owner AS o
           WHERE o.released AND o.wake_at <= now()
             AND NOT EXISTS (
               SELECT 1 FROM log_offers
               WHERE log_id = o.log_id AND NOT consumed
             )
         )
         SELECT due.log_id AS "logId", due.harness, due.reason
         FROM due
         JOIN log_owner AS o USING (log_id)
         WHERE ($1::text[] IS NULL OR due.harness = ANY($1::text[]))
           AND (o.affinity IS NULL
             OR o.affinity = $2
             OR NOT EXISTS (
               SELECT 1 FROM log_hosts AS h
               WHERE h.host_id = o.affinity AND h.expires_at > now()
             ))
         ORDER BY due.due_at
         LIMIT $3`,
        [harnesses ?? null, affinity ?? null, limit]
      )
    }
  }
}
