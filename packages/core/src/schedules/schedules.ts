import { Cron } from 'croner'
import { z } from 'zod'
import type { AnyTextAdapter } from '@tanstack/ai'
import {
  defineCommand,
  defineHarness,
  definePlugin,
  LogOwnedElsewhereError,
  type HarnessHost,
  type HarnessUser
} from '@tanstack/ai-harness'
import { HOST_USER } from '#/host/access.ts'
import type { LeveledLog } from '#/host/tanstack-logger.ts'
import { NoFreePlaceError } from '#/workers/start/start-refusals.ts'
import type { WorkerTask } from '#/workers/start/worker-task.ts'

export type Schedule = {
  name: string
  cron: string
  timeZone?: string
  starter: HarnessUser
  repository: string
  task: string
  entrySkill?: string
}

type ScheduleLog = Pick<LeveledLog, 'warn'>

type CreateSchedulesParams = {
  host: HarnessHost
  adapter: AnyTextAdapter
  schedules: readonly Schedule[]
  isStarter: (user: HarnessUser) => boolean
  startWorker: (task: WorkerTask) => Promise<{ threadId: string }>
  logger: ScheduleLog
}

const SCHEDULES_HARNESS = 'workcell/schedules'

const SCHEDULES_PLUGIN = 'workcell/schedules'

const RUN_SLOT = 'run-slot'

const THREAD_PREFIX = 'schedule:'

const WAKE_MARGIN_MS = 1000

const RETRY_WITHOUT_PLACE_MS = 300_000

const LONGEST_TIMER_MS = 2_147_483_647

const scheduleStateSchema = z.object({ lastSlot: z.string().optional() })

type ScheduleState = z.infer<typeof scheduleStateSchema>

type Timer = { current?: NodeJS.Timeout; isStopped: boolean }

function threadIdOf(name: string) {
  return `${THREAD_PREFIX}${name}`
}

function slotInputIdOf(name: string, slot: string) {
  return `${THREAD_PREFIX}${name}:${slot}`
}

function cronOf({ cron, timeZone }: Schedule) {
  return new Cron(cron, { timezone: timeZone, paused: true })
}

export function requireCron(schedule: Schedule) {
  cronOf(schedule)
}

function nextSlotOf(schedule: Schedule, after: Date) {
  return cronOf(schedule).nextRun(after) ?? undefined
}

type ArmParams = {
  schedule: Schedule
  slot: string
  at: number
  scheduleId?: string
}

export function createSchedules({
  host,
  adapter,
  schedules,
  isStarter,
  startWorker,
  logger
}: CreateSchedulesParams) {
  const scheduleOfThread = new Map(
    schedules.map((schedule) => {
      return [threadIdOf(schedule.name), schedule]
    })
  )
  const plannedAt = new Map<string, number>()
  const timer: Timer = { isStopped: false }

  const runSlot = async (schedule: Schedule, slot: string) => {
    if (!isStarter(schedule.starter)) {
      logger.warn(
        { schedule: schedule.name, starterId: schedule.starter.id },
        'The schedule starts no worker: its starter may no longer start work.'
      )

      return 'refused'
    }

    try {
      await startWorker({
        starter: schedule.starter,
        repository: schedule.repository,
        task: schedule.task,
        subject: `${schedule.name} ${slot}`,
        entrySkill: schedule.entrySkill,
        inputId: slotInputIdOf(schedule.name, slot)
      })

      return 'started'
    } catch (error) {
      if (error instanceof NoFreePlaceError) {
        return 'no_free_place'
      }

      logger.warn(
        { error, schedule: schedule.name, slot },
        'The schedule could not start the worker of its slot.'
      )

      return 'failed'
    }
  }

  const plugin = definePlugin({
    name: SCHEDULES_PLUGIN,
    setup: (setupContext) => {
      const state = setupContext.state<ScheduleState>({})
      const schedule = scheduleOfThread.get(setupContext.session.threadId)

      return {
        commands: {
          [RUN_SLOT]: defineCommand({
            description: 'Start the worker of one slot of this schedule',
            input: z.object({ slot: z.string() }),
            run: async ({ slot }, { step }) => {
              if (schedule === undefined) {
                return
              }

              await state.update(({ lastSlot }) => {
                return {
                  lastSlot:
                    lastSlot !== undefined && lastSlot > slot ? lastSlot : slot
                }
              })
              const outcome = await step.do('start', async () => {
                return runSlot(schedule, slot)
              })

              if (outcome === 'no_free_place') {
                const retryAt = Date.now() + RETRY_WITHOUT_PLACE_MS
                void arm({
                  schedule,
                  slot,
                  at: retryAt,
                  scheduleId: `${slot}:retry:${retryAt}`
                })

                return
              }

              const next = nextSlotOf(schedule, new Date())

              if (next !== undefined) {
                void arm({
                  schedule,
                  slot: next.toISOString(),
                  at: next.getTime()
                })
              }
            }
          })
        }
      }
    }
  })

  const harness = defineHarness({
    name: SCHEDULES_HARNESS,
    adapter,
    plugins: () => {
      return [plugin]
    }
  })

  const sweep = async () => {
    if (timer.isStopped) {
      return
    }

    try {
      await host.resumePending({ harnesses: [harness] })
    } catch (error) {
      logger.warn({ error }, 'A wake of the schedules failed.')
    }

    const now = new Date()

    for (const schedule of schedules) {
      const at = plannedAt.get(schedule.name)

      if (at !== undefined && at <= now.getTime()) {
        const next = nextSlotOf(schedule, now)
        plannedAt.set(schedule.name, next?.getTime() ?? Infinity)
      }
    }

    planTimer()
  }

  const planTimer = () => {
    clearTimeout(timer.current)

    if (timer.isStopped) {
      return
    }

    const earliest = Math.min(...plannedAt.values())

    if (!Number.isFinite(earliest)) {
      return
    }

    const waitMs = Math.min(
      Math.max(0, earliest - Date.now()) + WAKE_MARGIN_MS,
      LONGEST_TIMER_MS
    )
    timer.current = setTimeout(() => {
      void sweep()
    }, waitMs)
    timer.current.unref()
  }

  async function arm({ schedule, slot, at, scheduleId = slot }: ArmParams) {
    plannedAt.set(
      schedule.name,
      Math.min(plannedAt.get(schedule.name) ?? Infinity, at)
    )
    planTimer()

    try {
      await using session = await host.open(harness, {
        threadId: threadIdOf(schedule.name),
        user: HOST_USER
      })
      await session.schedule({
        at,
        scheduleId,
        input: { op: 'command', name: RUN_SLOT, input: { slot } }
      })
    } catch (error) {
      if (!(error instanceof LogOwnedElsewhereError)) {
        logger.warn(
          { error, schedule: schedule.name, slot },
          'The schedule could not plan its slot.'
        )
      }
    }
  }

  const lastSlotOf = async (schedule: Schedule) => {
    const view = await host.observe(harness, {
      user: HOST_USER,
      threadId: threadIdOf(schedule.name)
    })
    const { plugins } = await view.snapshot()

    return scheduleStateSchema.safeParse(plugins[SCHEDULES_PLUGIN]).data
      ?.lastSlot
  }

  const ensure = async (schedule: Schedule) => {
    const now = new Date()
    const lastSlot = await lastSlotOf(schedule)
    const missed =
      lastSlot === undefined
        ? undefined
        : nextSlotOf(schedule, new Date(lastSlot))

    if (missed !== undefined && missed <= now) {
      await arm({
        schedule,
        slot: missed.toISOString(),
        at: now.getTime(),
        scheduleId: `${missed.toISOString()}:missed:${now.getTime()}`
      })

      return
    }

    const next = nextSlotOf(schedule, now)

    if (next !== undefined) {
      await arm({ schedule, slot: next.toISOString(), at: next.getTime() })
    }
  }

  return {
    harness,
    start: async () => {
      await Promise.all(schedules.map(ensure))
      await sweep()
    },
    [Symbol.asyncDispose]: async () => {
      timer.isStopped = true
      clearTimeout(timer.current)
    }
  }
}
