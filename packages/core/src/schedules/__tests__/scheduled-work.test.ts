import { describe, expect, it } from 'vitest'
import { createHarnessHost } from '@tanstack/ai-harness'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import {
  openScheduledWork,
  ScheduleConfigError
} from '#/schedules/scheduled-work.ts'
import type { Schedule } from '#/schedules/schedules.ts'
import { skillVersions } from '#/skills/skill-versions.ts'
import { SILENT_HOST_LOGGER, TEST_STARTER } from '#/testing/test-doubles.ts'

const RETRO: Schedule = {
  name: 'retro',
  cron: '0 9 * * MON',
  starter: TEST_STARTER,
  repository: 'acme/app',
  task: 'Run the weekly retro.',
  entrySkill: 'retro'
}

function openWith(schedules: readonly Schedule[]) {
  return () => {
    return openScheduledWork({
      host: createHarnessHost({ logger: SILENT_HOST_LOGGER }),
      adapter: fakeText(),
      schedules,
      isStarter: ({ id }) => {
        return id === TEST_STARTER.id
      },
      repositories: ['acme/app'],
      workcellSkills: {
        projectServers: [],
        versions: skillVersions(memoryPersistence().stores.metadata)
      },
      logger: { warn: () => {} }
    })
  }
}

describe('the schedules of a config', () => {
  it.each([
    ['a starter who may not start work', { starter: { id: 'stranger' } }],
    ['a repository no sandbox runs', { repository: 'acme/elsewhere' }],
    ['a cron rule that does not parse', { cron: 'every monday' }],
    ['a time zone that does not exist', { timeZone: 'Europe/Nowhere' }]
  ])('refuse to start with %s', (_case, change) => {
    expect(openWith([{ ...RETRO, ...change }])).toThrow(ScheduleConfigError)
  })

  it('name the wrong part of a cron rule when they refuse it', () => {
    expect(openWith([{ ...RETRO, cron: '0 25 * * MON' }])).toThrow(/hour/iu)
  })

  it('refuse to start with two schedules of one name', () => {
    expect(openWith([RETRO, RETRO])).toThrow(ScheduleConfigError)
  })

  it('add the retro skill to the workers only when a schedule runs it', () => {
    const skills = { dirs: ['./skills'] }

    expect(openWith([RETRO])().withRetroSkill(skills).dirs).toHaveLength(2)
    expect(
      openWith([{ ...RETRO, entrySkill: undefined }])().withRetroSkill(skills)
        .dirs
    ).toStrictEqual(['./skills'])
  })
})
