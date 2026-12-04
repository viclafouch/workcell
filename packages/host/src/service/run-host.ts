import { once } from 'node:events'
import { StartRefusalError } from '@workcell/core'

type LogLine = (details: Record<string, unknown>, message: string) => void

const STOP_SIGNALS = ['SIGINT', 'SIGTERM'] as const

export async function runHost(
  serve: (stop: Promise<NodeJS.Signals>) => Promise<void>,
  log: { error: LogLine }
) {
  const stop = Promise.race(
    STOP_SIGNALS.map(async (signal) => {
      await once(process, signal)

      return signal
    })
  )

  try {
    await serve(stop)
  } catch (error) {
    if (!(error instanceof StartRefusalError)) {
      throw error
    }

    log.error(error.details, error.message)
  }
}
