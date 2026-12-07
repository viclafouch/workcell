import { setTimeout } from 'node:timers/promises'

const PENDING_MERGE_READ_MS = 30_000

type LogLine = (details: Record<string, unknown>, message: string) => void

type PullRequestReadsParams = {
  read: () => Promise<void>
  hasPendingMerge: () => boolean
  logger: { error: LogLine }
}

export function pullRequestReads({
  read,
  hasPendingMerge,
  logger
}: PullRequestReadsParams) {
  let reading = Promise.resolve<unknown>(null)
  let watching: AbortSignal | null = null
  let isReadAheadOfMerge = false

  const readInTurn = async () => {
    const previous = reading
    const { promise, resolve } = Promise.withResolvers<null>()
    reading = promise

    try {
      await previous
      await read()
    } finally {
      resolve(null)
    }
  }

  const readAheadOfMerge = async (signal: AbortSignal) => {
    isReadAheadOfMerge = true

    try {
      await setTimeout(PENDING_MERGE_READ_MS, null, { signal, ref: false })
    } catch {
      return
    } finally {
      isReadAheadOfMerge = false
    }

    await readOnEvent()
  }

  const readOnEvent = async () => {
    try {
      await readInTurn()
    } catch (error) {
      logger.error(
        { error },
        'pull request read failed: the next event reads again'
      )
    }

    if (
      watching !== null &&
      !watching.aborted &&
      !isReadAheadOfMerge &&
      hasPendingMerge()
    ) {
      void readAheadOfMerge(watching)
    }
  }

  return {
    readInTurn,
    readOnEvent,
    watch: async (signal: AbortSignal) => {
      watching = signal
      await readOnEvent()
    }
  }
}
