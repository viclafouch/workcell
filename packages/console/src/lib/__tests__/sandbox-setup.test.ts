import { describe, expect, it } from 'vitest'
import { setupStepsOf } from '#/lib/sandbox-setup.ts'

const STARTED_AT = 1_765_000_000_000

const LIMIT_MS = 300_000

const CREATE_MS = 4000

const CLONE_MS = 9000

const cloneStartedAt = STARTED_AT + CREATE_MS

const setupStartedAt = cloneStartedAt + CLONE_MS

describe('the setup steps of a session view', () => {
  it('reads each step done with its end and the running one with its start from the plugin state', () => {
    const setup = {
      steps: [
        {
          step: 'create',
          startedAt: STARTED_AT,
          limitMs: LIMIT_MS,
          endedAt: cloneStartedAt
        },
        {
          step: 'clone',
          startedAt: cloneStartedAt,
          limitMs: LIMIT_MS,
          endedAt: setupStartedAt,
          failed: true
        },
        {
          step: 'setup',
          commands: ['pnpm install'],
          startedAt: setupStartedAt,
          limitMs: LIMIT_MS
        }
      ]
    }

    expect(setupStepsOf(setup)).toStrictEqual([
      {
        step: 'create',
        commands: undefined,
        status: 'done',
        startedAt: STARTED_AT,
        endedAt: cloneStartedAt
      },
      {
        step: 'clone',
        commands: undefined,
        status: 'failed',
        startedAt: cloneStartedAt,
        endedAt: setupStartedAt
      },
      {
        step: 'setup',
        commands: ['pnpm install'],
        status: 'running',
        startedAt: setupStartedAt,
        endedAt: undefined
      }
    ])
  })

  it('reads no step from no setup state, or a state of another shape', () => {
    expect(setupStepsOf(undefined)).toStrictEqual([])
    expect(setupStepsOf({ steps: 'none' })).toStrictEqual([])
  })
})
