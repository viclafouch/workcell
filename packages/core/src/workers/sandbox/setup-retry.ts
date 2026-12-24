import { addAbortListener } from 'node:events'
import { AsyncRetryer } from '@tanstack/pacer'
import type { setupSteps, StepLog } from './setup-steps.ts'

const ABANDON_AFTER_ABORT_MS = 10_000

const SETUP_ATTEMPTS = 2

export type SetupAttempt = {
  steps: ReturnType<typeof setupSteps>
  signal: AbortSignal
}

export async function untilStopped<Result>(
  attempt: Promise<Result>,
  signal: AbortSignal
) {
  const abandoned = Promise.withResolvers<never>()
  let timer: NodeJS.Timeout | null = null
  using _abortListener = addAbortListener(signal, () => {
    timer = setTimeout(() => {
      abandoned.reject(signal.reason)
    }, ABANDON_AFTER_ABORT_MS)
  })

  try {
    const result = await Promise.race([attempt, abandoned.promise])
    signal.throwIfAborted()

    return result
  } finally {
    clearTimeout(timer ?? undefined)
  }
}

type OpenWithRetryParams<Opened> = {
  openOnce: () => Promise<Opened>
  signal: AbortSignal
  log: StepLog
  endBlocked: () => Promise<void>
}

export async function openWithRetry<Opened>({
  openOnce,
  signal,
  log,
  endBlocked
}: OpenWithRetryParams<Opened>) {
  const retryer = new AsyncRetryer(openOnce, {
    maxAttempts: () => {
      return signal.aborted ? 1 : SETUP_ATTEMPTS
    },
    baseWait: 0,
    onRetry: () => {
      log.warn({}, 'sandbox setup runs again on a fresh sandbox')
    }
  })

  try {
    const opened = await retryer.execute()

    if (opened === undefined) {
      throw new Error('The sandbox setup ended with no sandbox.')
    }

    return opened
  } catch (error) {
    if (!signal.aborted) {
      await endBlocked()
    }

    throw error
  }
}
