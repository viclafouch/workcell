import { describe, expect, it } from 'vitest'
import { createHarnessHost } from '@tanstack/ai-harness'
import { fakeText } from '@tanstack/ai/testing'
import { createSchedules, type Schedule } from '#/schedules/schedules.ts'
import type { Database } from '#/store/database.ts'
import { createHarnessPersistence } from '#/store/harness-persistence.ts'
import {
  createMigratedDatabase,
  openTestDatabase
} from '#/testing/test-database.ts'
import { SILENT_HOST_LOGGER, TEST_STARTER } from '#/testing/test-doubles.ts'
import type { WorkerTask } from '#/workers/workers.ts'

const EVERY_SECOND = '* * * * * *'

const EVERY_TWO_SECONDS = '*/2 * * * * *'

const EVERY_THREE_SECONDS = '*/3 * * * * *'

const SLOT_TIMEOUT_MS = 6000

const MISSED_SLOTS = 2

const SLOTS_TO_COMPARE = 2

const RENEWAL_UNDER_LOAD = 1

const REFUSED_SLOTS = 2

const SLOTS_OF_TWO_HOSTS = 3

const RETRO: Schedule = {
  name: 'retro',
  cron: EVERY_SECOND,
  starter: TEST_STARTER,
  repository: 'acme/app',
  task: 'Run the weekly retro.'
}

type StartedTask = WorkerTask & { inputId: string; queries: number }

const WITNESS: Schedule = {
  ...RETRO,
  name: 'witness',
  task: 'Mark the time while the retro host is down.'
}

const QUERY_METHODS = new Set<string | symbol>(['query', 'transaction'])

function countedQueries(database: Database) {
  const counter = { queries: 0 }
  const counted = new Proxy(database, {
    get: (target, key, receiver) => {
      if (QUERY_METHODS.has(key)) {
        counter.queries += 1
      }

      const value: unknown = Reflect.get(target, key, receiver)

      return value
    }
  })

  return { counter, database: counted }
}

async function startScheduleHost(
  url: string,
  started: StartedTask[],
  {
    schedule = RETRO,
    isStarter = () => {
      return true
    },
    failFirstStart = false
  }: {
    schedule?: Schedule
    isStarter?: (user: { id: string }) => boolean
    failFirstStart?: boolean
  } = {}
) {
  const warnings: unknown[] = []
  const opened = openTestDatabase(url)
  const { database, counter } = countedQueries(opened)
  const host = createHarnessHost({
    persistence: createHarnessPersistence({
      database,
      logger: SILENT_HOST_LOGGER
    }),
    lifecycle: { closeIdleSessionsAfterMs: 0 },
    logger: SILENT_HOST_LOGGER
  })
  const schedules = createSchedules({
    host,
    adapter: fakeText(),
    schedules: [schedule],
    isStarter,
    startWorker: async (task) => {
      if (failFirstStart && warnings.length === 0) {
        throw new Error('The sandbox provider is down.')
      }

      started.push({
        ...task,
        inputId: task.inputId ?? '',
        queries: counter.queries
      })

      return { threadId: `worker-${started.length}` }
    },
    logger: {
      warn: (details) => {
        warnings.push(details)
      }
    }
  })
  await schedules.start()

  return {
    counter,
    warnings,
    [Symbol.asyncDispose]: async () => {
      await schedules[Symbol.asyncDispose]()
      await host.close({ recoverable: true })
      await opened.close()
    }
  }
}

function slotOf(inputId: string) {
  return inputId.slice(inputId.indexOf(':', inputId.indexOf(':') + 1) + 1)
}

function lastSlotOf(started: readonly StartedTask[]) {
  return slotOf(started.at(-1)?.inputId ?? '')
}

function slotsAfter(started: readonly StartedTask[], after: string) {
  return slotsOf(started).filter((inputId) => {
    return slotOf(inputId) > after
  })
}

function missedSlotsOf(started: readonly StartedTask[], downUntil: string) {
  return [
    ...new Set(
      slotsOf(started)
        .map(slotOf)
        .filter((slot) => {
          return slot <= downUntil
        })
    )
  ]
}

async function queriesOfOneSlot(cron: string) {
  const started: StartedTask[] = []
  await using _host = await startScheduleHost(
    await createMigratedDatabase(),
    started,
    { schedule: { ...RETRO, cron } }
  )
  await expect
    .poll(() => {
      return started.length
    })
    .toBeGreaterThanOrEqual(SLOTS_TO_COMPARE)
  const [first, second] = started

  return (second?.queries ?? 0) - (first?.queries ?? 0)
}

function slotsOf(started: readonly StartedTask[]) {
  return started.map(({ inputId }) => {
    return inputId
  })
}

describe('a schedule in config', () => {
  it('starts one worker at each slot, with the task, the repository and the starter of the schedule', async () => {
    const url = await createMigratedDatabase()
    const started: StartedTask[] = []
    await using _host = await startScheduleHost(url, started)

    await expect
      .poll(
        () => {
          return started.length
        },
        { timeout: SLOT_TIMEOUT_MS }
      )
      .toBeGreaterThanOrEqual(2)

    expect(started[0]).toMatchObject({
      starter: TEST_STARTER,
      repository: 'acme/app',
      task: 'Run the weekly retro.'
    })
    expect(slotsOf(started)[0]).toMatch(/^schedule:retro:\d{4}-\d{2}-\d{2}T/u)
    expect(new Set(slotsOf(started)).size).toBe(started.length)
    expect(
      new Set(
        started.map(({ subject }) => {
          return subject
        })
      ).size
    ).toBe(started.length)
  })

  it('starts each slot once, with two hosts on one database', async () => {
    const url = await createMigratedDatabase()
    const started: StartedTask[] = []
    await using _first = await startScheduleHost(url, started)
    await using _second = await startScheduleHost(url, started)

    await expect
      .poll(
        () => {
          return started.length
        },
        { timeout: SLOT_TIMEOUT_MS }
      )
      .toBeGreaterThanOrEqual(SLOTS_OF_TWO_HOSTS)

    expect(new Set(slotsOf(started)).size).toBe(started.length)
  })

  it('runs the slots it missed while the host was down once, at the next start', async () => {
    const url = await createMigratedDatabase()
    const started: StartedTask[] = []
    const everyTwoSeconds = { schedule: { ...RETRO, cron: EVERY_TWO_SECONDS } }
    {
      await using _first = await startScheduleHost(
        url,
        started,
        everyTwoSeconds
      )
      await expect
        .poll(() => {
          return started.length
        })
        .toBeGreaterThanOrEqual(1)
    }
    const beforeTheStop = started.length
    const witnessed: StartedTask[] = []
    {
      await using _witness = await startScheduleHost(url, witnessed, {
        schedule: { ...WITNESS, cron: EVERY_TWO_SECONDS }
      })
      await expect
        .poll(() => {
          return witnessed.length
        })
        .toBeGreaterThanOrEqual(MISSED_SLOTS)
    }
    const downUntil = lastSlotOf(witnessed)
    await using _next = await startScheduleHost(url, started, everyTwoSeconds)
    await expect
      .poll(() => {
        return slotsAfter(started.slice(beforeTheStop), downUntil)
      })
      .not.toHaveLength(0)

    expect(missedSlotsOf(started.slice(beforeTheStop), downUntil)).toHaveLength(
      1
    )
  })

  it('spends the same queries on a slot whether slots come every second or every 3, so it holds nothing between them but a renewal under load', async () => {
    const everySecond = await queriesOfOneSlot(EVERY_SECOND)
    const everyThreeSeconds = await queriesOfOneSlot(EVERY_THREE_SECONDS)

    expect(everyThreeSeconds).toBeLessThanOrEqual(
      everySecond + RENEWAL_UNDER_LOAD
    )
  })

  it('starts no worker once the author of the schedule lost the right to start one', async () => {
    const url = await createMigratedDatabase()
    const started: StartedTask[] = []
    await using host = await startScheduleHost(url, started, {
      isStarter: () => {
        return false
      }
    })

    await expect
      .poll(
        () => {
          return host.warnings.length
        },
        { timeout: SLOT_TIMEOUT_MS }
      )
      .toBeGreaterThanOrEqual(REFUSED_SLOTS)
    expect(started).toStrictEqual([])
  })

  it('goes on to the next slot when a worker fails to start', async () => {
    const url = await createMigratedDatabase()
    const started: StartedTask[] = []
    await using host = await startScheduleHost(url, started, {
      failFirstStart: true
    })

    await expect
      .poll(
        () => {
          return started.length
        },
        { timeout: SLOT_TIMEOUT_MS }
      )
      .toBeGreaterThanOrEqual(1)
    expect(host.warnings).toHaveLength(1)
  })
})
