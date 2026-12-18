import {
  Pool,
  TypeOverrides,
  types,
  type PoolClient,
  type QueryResultRow
} from 'pg'
import {
  COLD_START_CONNECTION_TIMEOUT_MS,
  connectWithRetry,
  readErrorCode,
  type DatabaseLogger
} from './connection.ts'
import {
  findPendingMigrations,
  MIGRATIONS_DIRECTORY
} from './migrate-database.ts'
import { createNotificationHub } from './notification-hub.ts'

type RunOnParams = {
  client: PoolClient
  name: string
  text: string
  values?: readonly unknown[]
}

type OpenDatabaseParams = {
  url: string
  directUrl: string
  logger: DatabaseLogger
}

export type TransactionQuery = <Row extends QueryResultRow>(
  text: string,
  values?: readonly unknown[]
) => Promise<Row[]>

export const DATABASE_SECRET_NAMES = [
  'DATABASE_URL',
  'DATABASE_URL_UNPOOLED'
] as const

const IDLE_CONNECTION_TIMEOUT_MS = 10_000

function createDatabaseTypes() {
  const overrides = new TypeOverrides()
  overrides.setTypeParser(types.builtins.INT8, Number)

  return overrides
}

class DatabaseQueryError extends Error {
  readonly queryName: string

  readonly code: string | undefined

  constructor(queryName: string, code: string | undefined) {
    super(`The query "${queryName}" failed with the code ${code ?? 'unknown'}.`)
    this.name = 'DatabaseQueryError'
    this.queryName = queryName
    this.code = code
  }
}

const LOST_CONNECTION_CLASSES = ['08', '57']

function matchIsLostConnection(error: unknown) {
  if (!(error instanceof DatabaseQueryError)) {
    return false
  }

  const { code } = error

  return (
    code === undefined ||
    LOST_CONNECTION_CLASSES.some((errorClass) => {
      return code.startsWith(errorClass)
    })
  )
}

export function openDatabase({ url, directUrl, logger }: OpenDatabaseParams) {
  const pool = new Pool({
    connectionString: url,
    enableChannelBinding: true,
    connectionTimeoutMillis: COLD_START_CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: IDLE_CONNECTION_TIMEOUT_MS,
    types: createDatabaseTypes()
  })
  const notifications = createNotificationHub(directUrl, logger)

  pool.on('error', (error) => {
    logger.warn(
      { code: readErrorCode(error) },
      'The server closed an idle database connection.'
    )
  })

  const close = async () => {
    await notifications.close()
    await pool.end()
  }

  const failQuery = (name: string, error: unknown) => {
    const code = readErrorCode(error)
    logger.error({ queryName: name, code }, 'The query failed.')

    return new DatabaseQueryError(name, code)
  }

  const connect = async (name: string) => {
    try {
      return await connectWithRetry(async () => {
        return pool.connect()
      }, logger)
    } catch (error) {
      throw failQuery(name, error)
    }
  }

  const runOn = async <Row extends QueryResultRow>({
    client,
    name,
    text,
    values = []
  }: RunOnParams) => {
    try {
      const result = await client.query<Row>(text, [...values])

      return result.rows
    } catch (error) {
      throw failQuery(name, error)
    }
  }

  const lend = async <Result>(
    name: string,
    use: (client: PoolClient, markBroken: () => void) => Promise<Result>
  ) => {
    const client = await connect(name)
    let isBroken = false
    const markBroken = () => {
      isBroken = true
    }
    const onLostConnection = (error: Error) => {
      markBroken()
      logger.warn(
        { queryName: name, code: readErrorCode(error) },
        'The database connection of a query broke.'
      )
    }
    client.on('error', onLostConnection)

    try {
      return await use(client, markBroken)
    } catch (error) {
      if (matchIsLostConnection(error)) {
        markBroken()
      }

      throw error
    } finally {
      client.off('error', onLostConnection)
      client.release(isBroken)
    }
  }

  return {
    query: async <Row extends QueryResultRow>(
      name: string,
      text: string,
      values: readonly unknown[] = []
    ) => {
      return lend(name, async (client) => {
        return runOn<Row>({ client, name, text, values })
      })
    },
    transaction: async <Result>(
      name: string,
      work: (query: TransactionQuery) => Promise<Result>
    ) => {
      return lend(name, async (client, markBroken) => {
        try {
          await runOn({ client, name, text: 'BEGIN' })
          const result = await work(async (text, values) => {
            return runOn({ client, name, text, values })
          })
          await runOn({ client, name, text: 'COMMIT' })

          return result
        } catch (error) {
          try {
            await client.query('ROLLBACK')
          } catch {
            markBroken()
          }

          throw error
        }
      })
    },
    pendingMigrations: async () => {
      return findPendingMigrations({
        url: directUrl,
        directory: MIGRATIONS_DIRECTORY
      })
    },
    listen: notifications.listen,
    close,
    [Symbol.asyncDispose]: close
  }
}

export type Database = ReturnType<typeof openDatabase>
