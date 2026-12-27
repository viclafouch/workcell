import { startPasses } from '@workcell/core'
import type { LogLine } from './chat-logger.ts'

const CLEANUP_INTERVAL_MS = 86_400_000

type StateCleanupParams = {
  state: { cleanup: () => Promise<number> }
  logger: {
    child: (bindings: Record<string, unknown>) => { error: LogLine }
  }
}

export function createStateCleanup({ state, logger }: StateCleanupParams) {
  const log = logger.child({ module: 'chat' })

  const deleteBatches = async (): Promise<void> => {
    const deleted = await state.cleanup()

    if (deleted > 0) {
      await deleteBatches()
    }
  }

  const deleteExpiredRows = async () => {
    try {
      await deleteBatches()
    } catch (error) {
      log.error(
        { error },
        'expired chat rows not deleted: the next pass deletes them'
      )
    }
  }

  return {
    start: () => {
      return startPasses(CLEANUP_INTERVAL_MS, deleteExpiredRows)
    }
  }
}
