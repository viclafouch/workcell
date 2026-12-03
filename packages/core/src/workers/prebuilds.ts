import type { WorkerLogger } from './lifecycle.ts'

export type Prebuild = {
  version: (signal: AbortSignal) => Promise<string>
  ensure: (version: string, signal: AbortSignal) => Promise<void>
}

async function untilAborted(work: Promise<void>, signal: AbortSignal) {
  const aborted = Promise.withResolvers<never>()
  const abort = () => {
    aborted.reject(signal.reason)
  }
  signal.addEventListener('abort', abort, { once: true })

  try {
    await Promise.race([work, aborted.promise])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

export const PREBUILD_LIMIT_MS = 3_000_000

type CreatePrebuildsParams = {
  prebuilds: Readonly<Record<string, Prebuild>>
  logger: WorkerLogger
  limitMs?: number
}

export type Prebuilds = ReturnType<typeof createPrebuilds>

export function createPrebuilds({
  prebuilds,
  logger,
  limitMs = PREBUILD_LIMIT_MS
}: CreatePrebuildsParams) {
  const log = logger.child({ module: 'prebuilds' })
  const controller = new AbortController()
  const running = new Map<string, Promise<void>>()
  const attempted = new Set<string>()

  const round = async (repository: string, prebuild: Prebuild) => {
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(limitMs)
    ])

    try {
      const version = await prebuild.version(signal)
      await prebuild.ensure(version, signal)
      log.info({ repository, version }, 'prebuild ready')
    } catch (error) {
      if (!controller.signal.aborted) {
        log.error({ repository, error }, 'prebuild failed')
      }
    }
  }

  const roundOnce = (repository: string, prebuild: Prebuild) => {
    const known = running.get(repository)

    if (known !== undefined) {
      return known
    }

    const started = (async () => {
      try {
        await round(repository, prebuild)
      } finally {
        running.delete(repository)
        attempted.add(repository)
      }
    })()
    running.set(repository, started)

    return started
  }

  return {
    start: () => {
      for (const [repository, prebuild] of Object.entries(prebuilds)) {
        void roundOnce(repository, prebuild)
      }
    },
    ready: async (repository: string, signal: AbortSignal) => {
      const prebuild = prebuilds[repository]

      if (prebuild === undefined) {
        return
      }

      signal.throwIfAborted()
      const refreshing = roundOnce(repository, prebuild)

      if (!attempted.has(repository)) {
        await untilAborted(refreshing, signal)
      }
    },
    [Symbol.asyncDispose]: async () => {
      controller.abort()
      await Promise.all(running.values())
    }
  }
}
