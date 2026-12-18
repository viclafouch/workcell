import { describe, expect, it, vi } from 'vitest'
import {
  createPrebuilds,
  type Prebuild,
  type Prebuilds
} from '#/workers/sandbox/prebuilds.ts'

const REPOSITORY = 'owner/app'

const FIRST_VERSION = 'lockfile-1'

const MOVED_VERSION = 'lockfile-2'

const SHORT_LIMIT_MS = 50

type HeldPrebuild = Prebuild & {
  ensured: string[]
  finish: () => void
  fail: (error: Error) => void
}

function heldPrebuild(versions: string[]): HeldPrebuild {
  const ensured: string[] = []
  let current = Promise.withResolvers<null>()

  return {
    ensured,
    version: async () => {
      return versions.shift() ?? FIRST_VERSION
    },
    ensure: async (version, signal) => {
      ensured.push(version)
      const held = current
      signal.addEventListener(
        'abort',
        () => {
          held.reject(signal.reason)
        },
        { once: true }
      )
      await held.promise
    },
    finish: () => {
      current.resolve(null)
      current = Promise.withResolvers<null>()
    },
    fail: (error) => {
      current.reject(error)
      current = Promise.withResolvers<null>()
    }
  }
}

type LogLine = (
  details: { repository?: string; error?: unknown },
  message: string
) => void

function testLogger() {
  const lines = {
    info: vi.fn<LogLine>(),
    warn: vi.fn<LogLine>(),
    error: vi.fn<LogLine>()
  }

  return {
    lines,
    child: () => {
      return lines
    }
  }
}

function openPrebuilds(prebuild: Prebuild, limitMs?: number) {
  const logger = testLogger()
  const prebuilds = createPrebuilds({
    prebuilds: { [REPOSITORY]: prebuild },
    logger,
    limitMs
  })

  return { prebuilds, logger }
}

function settledFlag(promise: Promise<unknown>) {
  const flag = { isSettled: false }
  void promise.finally(() => {
    flag.isSettled = true
  })

  return flag
}

const NO_STOP = new AbortController().signal

async function ensuredVersions(prebuild: HeldPrebuild, versions: string[]) {
  await vi.waitFor(() => {
    expect(prebuild.ensured).toStrictEqual(versions)
  })
}

async function firstPrebuildDone(prebuilds: Prebuilds, prebuild: HeldPrebuild) {
  await ensuredVersions(prebuild, [FIRST_VERSION])
  prebuild.finish()
  await prebuilds.ready(REPOSITORY, NO_STOP)
}

describe('the prebuild of a repository', () => {
  it('builds at the start of the host, and the first worker waits for it', async () => {
    const prebuild = heldPrebuild([FIRST_VERSION])
    const { prebuilds } = openPrebuilds(prebuild)

    prebuilds.start()
    const firstWorker = settledFlag(prebuilds.ready(REPOSITORY, NO_STOP))
    await ensuredVersions(prebuild, [FIRST_VERSION])

    expect(firstWorker.isSettled).toBe(false)

    prebuild.finish()

    await vi.waitFor(() => {
      expect(firstWorker.isSettled).toBe(true)
    })
  })

  it('checks the version again when a later worker starts, and refreshes in the background', async () => {
    const prebuild = heldPrebuild([FIRST_VERSION, MOVED_VERSION])
    const { prebuilds } = openPrebuilds(prebuild)
    prebuilds.start()
    await firstPrebuildDone(prebuilds, prebuild)

    await prebuilds.ready(REPOSITORY, NO_STOP)
    await ensuredVersions(prebuild, [FIRST_VERSION, MOVED_VERSION])

    expect(prebuild.ensured).toStrictEqual([FIRST_VERSION, MOVED_VERSION])
  })

  it('lets the worker start on the last good prebuild, and logs the cause, when a prebuild fails', async () => {
    const prebuild = heldPrebuild([FIRST_VERSION])
    const { prebuilds, logger } = openPrebuilds(prebuild)
    prebuilds.start()
    await ensuredVersions(prebuild, [FIRST_VERSION])

    const failure = new Error('The install ended with 1.')
    prebuild.fail(failure)
    await prebuilds.ready(REPOSITORY, NO_STOP)

    expect(logger.lines.error).toHaveBeenCalledExactlyOnceWith(
      { repository: REPOSITORY, error: failure },
      'prebuild failed'
    )
  })

  it('lets the worker start, and logs the cause, when a prebuild passes its limit', async () => {
    const prebuild = heldPrebuild([FIRST_VERSION])
    const { prebuilds, logger } = openPrebuilds(prebuild, SHORT_LIMIT_MS)
    prebuilds.start()

    await prebuilds.ready(REPOSITORY, NO_STOP)

    expect(logger.lines.error.mock.lastCall).toMatchObject([
      { repository: REPOSITORY, error: { name: 'TimeoutError' } },
      'prebuild failed'
    ])
  })

  it('runs one refresh when two workers start during it', async () => {
    const prebuild = heldPrebuild([FIRST_VERSION, MOVED_VERSION])
    const { prebuilds } = openPrebuilds(prebuild)
    prebuilds.start()
    await firstPrebuildDone(prebuilds, prebuild)

    await prebuilds.ready(REPOSITORY, NO_STOP)
    await ensuredVersions(prebuild, [FIRST_VERSION, MOVED_VERSION])
    await prebuilds.ready(REPOSITORY, NO_STOP)

    expect(prebuild.ensured).toStrictEqual([FIRST_VERSION, MOVED_VERSION])
  })

  it('stops the wait of a worker whose setup stops, while the first prebuild goes on', async () => {
    const prebuild = heldPrebuild([FIRST_VERSION])
    const { prebuilds } = openPrebuilds(prebuild)
    prebuilds.start()
    const stop = new AbortController()

    const waiting = prebuilds.ready(REPOSITORY, stop.signal)
    stop.abort(new Error('The prebuild step went past its limit.'))

    await expect(waiting).rejects.toThrow(
      'The prebuild step went past its limit.'
    )
    expect(prebuild.ensured).toStrictEqual([FIRST_VERSION])
  })

  it('stops a running prebuild when the host closes, with no failure logged', async () => {
    const prebuild = heldPrebuild([FIRST_VERSION])
    const { prebuilds, logger } = openPrebuilds(prebuild)
    prebuilds.start()
    await ensuredVersions(prebuild, [FIRST_VERSION])

    await prebuilds[Symbol.asyncDispose]()

    expect(logger.lines.error).not.toHaveBeenCalled()
  })
})
