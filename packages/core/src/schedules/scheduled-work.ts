import { Cron } from 'croner'
import type { AnyTextAdapter } from '@tanstack/ai'
import type { AnyHarness, HarnessHost } from '@tanstack/ai-harness'
import { StartRefusalError } from '#/host/start-refusal.ts'
import type { LeveledLog } from '#/host/tanstack-logger.ts'
import { retro, RETRO_SKILL, WORKCELL_SKILLS_DIR } from '#/retro/retro.ts'
import { readWeekSignals } from '#/retro/week-signals.ts'
import { createSchedules, type Schedule } from '#/schedules/schedules.ts'
import type { WorkcellSkills } from '#/skills/workcell-skills.ts'
import type { Workers } from '#/workers/workers.ts'

type ScheduledWorkParams = {
  host: HarnessHost
  adapter: AnyTextAdapter
  schedules: readonly Schedule[]
  isStarter: Parameters<typeof createSchedules>[0]['isStarter']
  repositories: readonly string[]
  workcellSkills: Pick<WorkcellSkills, 'projectServers' | 'versions'>
  logger: Pick<LeveledLog, 'warn'>
}

type RetroAttachment = {
  harnesses: readonly (AnyHarness | undefined)[]
  startWorker: Workers['startWorker']
}

class ScheduledWorkNotReadyError extends Error {
  constructor() {
    super('Scheduled work runs once the workers are ready.')
    this.name = 'ScheduledWorkNotReadyError'
  }
}

export class ScheduleConfigError extends StartRefusalError {
  constructor(schedule: string, cause: string) {
    super(
      `The schedule ${schedule} cannot run: ${cause} Fix its entry in the config, then start again.`,
      { schedule }
    )
    this.name = 'ScheduleConfigError'
  }
}

function requireRunnableSchedules(
  schedules: readonly Schedule[],
  {
    isStarter,
    repositories
  }: Pick<ScheduledWorkParams, 'isStarter' | 'repositories'>
) {
  for (const [index, schedule] of schedules.entries()) {
    const { name, starter, repository, cron, timeZone } = schedule

    if (
      schedules.slice(0, index).some((earlier) => {
        return earlier.name === name
      })
    ) {
      throw new ScheduleConfigError(name, 'another schedule has its name.')
    }

    if (!isStarter(starter)) {
      throw new ScheduleConfigError(
        name,
        `its starter ${starter.id} is not an allowed starter.`
      )
    }

    if (!repositories.includes(repository)) {
      throw new ScheduleConfigError(
        name,
        `no sandbox runs its repository ${repository}.`
      )
    }

    const rule = Cron.validate(cron, { timezone: timeZone })

    if (!rule.valid) {
      throw new ScheduleConfigError(
        name,
        `its cron rule ${cron} does not hold: ${rule.message}`
      )
    }
  }
}

export function openScheduledWork({
  host,
  adapter,
  schedules,
  isStarter,
  repositories,
  workcellSkills,
  logger
}: ScheduledWorkParams) {
  requireRunnableSchedules(schedules, { isStarter, repositories })
  const attached: Partial<RetroAttachment> = {}

  const startWorker: Workers['startWorker'] = async (task) => {
    if (attached.startWorker === undefined) {
      throw new ScheduledWorkNotReadyError()
    }

    return attached.startWorker(task)
  }

  const plugin = retro({
    readWeekSignals: async (since) => {
      return readWeekSignals({
        host,
        harnesses: (attached.harnesses ?? []).flatMap((harness) => {
          return harness ?? []
        }),
        skillVersions: workcellSkills.versions,
        since
      })
    },
    repositories,
    skillRepositories: Object.fromEntries(
      workcellSkills.projectServers.flatMap(({ prefix, repository }) => {
        return repository === undefined ? [] : [[prefix, repository]]
      })
    ),
    startWorker,
    triageAdapter: adapter
  })
  const scheduledWorkers = createSchedules({
    host,
    adapter,
    schedules,
    isStarter,
    startWorker,
    logger
  })

  const hasRetro = schedules.some(({ entrySkill }) => {
    return entrySkill === RETRO_SKILL
  })

  return {
    retroPlugin: plugin,
    withRetroSkill: <Skills extends { dirs: readonly string[] }>(
      skills: Skills
    ) => {
      return hasRetro
        ? { ...skills, dirs: [...skills.dirs, WORKCELL_SKILLS_DIR] }
        : skills
    },
    start: async (
      startWorkerOf: RetroAttachment['startWorker'],
      harnesses: RetroAttachment['harnesses']
    ) => {
      Object.assign(attached, { startWorker: startWorkerOf, harnesses })
      await scheduledWorkers.start()
    },
    [Symbol.asyncDispose]: scheduledWorkers[Symbol.asyncDispose]
  }
}
