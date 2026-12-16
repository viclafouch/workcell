import { describe, expect, it } from 'vitest'
import { setupRunsOf } from '#/lib/sandbox-setup.ts'

const STARTED_AT = 1_765_000_000_000

const LIMIT_MS = 300_000

const CREATE_MS = 4000

const CLONE_MS = 9000

const cloneStartedAt = STARTED_AT + CREATE_MS

const setupStartedAt = cloneStartedAt + CLONE_MS

const runOf = (startedAt: number) => {
  return {
    steps: [{ step: 'bind', startedAt, limitMs: LIMIT_MS, endedAt: startedAt }],
    endedAt: startedAt
  }
}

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

    expect(setupRunsOf(setup).steps).toStrictEqual([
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
    const none = { steps: [], earlierRuns: [] }

    expect(setupRunsOf(undefined)).toStrictEqual(none)
    expect(setupRunsOf({ steps: 'none' })).toStrictEqual(none)
  })

  it('keeps the label the project gives a setup command', () => {
    const [line] = setupRunsOf({
      steps: [
        {
          step: 'setup',
          commands: ['git fetch origin dev'],
          label: 'Caught up with dev',
          startedAt: STARTED_AT,
          limitMs: LIMIT_MS,
          endedAt: cloneStartedAt
        }
      ]
    }).steps

    expect(line).toMatchObject({
      label: 'Caught up with dev',
      commands: ['git fetch origin dev']
    })
  })

  it('keeps the earlier setups of a task, the latest first', () => {
    const runs = setupRunsOf({
      ...runOf(setupStartedAt),
      earlierRuns: [runOf(STARTED_AT), runOf(cloneStartedAt)]
    })

    expect(
      runs.earlierRuns.map(([first]) => {
        return first?.startedAt
      })
    ).toStrictEqual([cloneStartedAt, STARTED_AT])
  })
})
