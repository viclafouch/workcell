import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { definePlugin } from '@tanstack/ai-harness'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import {
  createOrigin,
  loggedLines,
  REPOSITORY
} from '#/workers/__tests__/worker-fixtures.ts'
import {
  liveSandboxKeys,
  openWorkers,
  openWorkerTestbed,
  waitForArchive
} from '#/workers/__tests__/worker-testbed.ts'
import { WorkerSandboxSetup } from '#/workers/sandbox/sandbox-setup.ts'
import type { SandboxSetupState } from '#/workers/sandbox/setup-state.ts'

const stepLineSchema = z.tuple([
  z.object({
    threadId: z.string(),
    step: z.string(),
    commands: z.array(z.string()).optional(),
    durationMs: z.number().nonnegative().optional(),
    cause: z.string().optional()
  }),
  z.string()
])

function setupStepLines(threadId: string) {
  return loggedLines.flatMap((line) => {
    const [details, message] = stepLineSchema
      .catch([{ threadId: '', step: '' }, ''])
      .parse(JSON.parse(line))

    if (details.threadId !== threadId || !message.startsWith('sandbox step')) {
      return []
    }

    return [
      {
        message,
        step: details.step,
        commands: details.commands,
        timed: details.durationMs !== undefined,
        failed: details.cause !== undefined
      }
    ]
  })
}

function failedStepCauses(threadId: string) {
  return loggedLines.flatMap((line) => {
    const [details, message] = stepLineSchema
      .catch([{ threadId: '', step: '' }, ''])
      .parse(JSON.parse(line))

    return details.threadId === threadId &&
      message === 'sandbox step failed' &&
      details.cause !== undefined
      ? [{ step: details.step, cause: details.cause }]
      : []
  })
}

function stepLine(
  message: string,
  step: string,
  {
    commands,
    timed = message !== 'sandbox step started',
    failed = false
  }: {
    commands?: string[]
    timed?: boolean
    failed?: boolean
  } = {}
) {
  return { message, step, commands, timed, failed }
}

function stepsOf(setup: Pick<SandboxSetupState, 'steps'> | undefined) {
  return (setup?.steps ?? []).map(({ step, commands }) => {
    return commands === undefined ? { step } : { step, commands }
  })
}

function recordSetupEvents() {
  const events: SandboxSetupState[] = []
  const plugin = definePlugin({
    name: 'test/record-sandbox-setup',
    setup: (setupContext) => {
      setupContext.on(WorkerSandboxSetup, (event) => {
        events.push(event)
      })

      return {}
    }
  })

  return { events, plugin }
}

describe('the setup of a worker sandbox', () => {
  let origin: Awaited<ReturnType<typeof createOrigin>>

  beforeAll(() => {
    return openWorkerTestbed()
  })

  beforeEach(async () => {
    origin = await createOrigin()

    return async () => {
      await origin.destroy()
    }
  })

  it('logs the start and the end of each step with its duration and the thread of the worker, and tells the worker plugins', async () => {
    const url = await createMigratedDatabase()
    const recorded = recordSetupEvents()
    await using agent = await openWorkers(url, [{ text: 'Done.' }], {
      originUrl: origin.url,
      setup: ['true', 'echo ready'],
      plugins: [recorded.plugin]
    })

    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await worker.firstTurn

    expect(setupStepLines(worker.threadId)).toStrictEqual([
      stepLine('sandbox step started', 'create'),
      stepLine('sandbox step ended', 'create'),
      stepLine('sandbox step started', 'clone'),
      stepLine('sandbox step ended', 'clone'),
      stepLine('sandbox step started', 'setup', { commands: ['true'] }),
      stepLine('sandbox step ended', 'setup', { commands: ['true'] }),
      stepLine('sandbox step started', 'setup', { commands: ['echo ready'] }),
      stepLine('sandbox step ended', 'setup', { commands: ['echo ready'] }),
      stepLine('sandbox step started', 'bind'),
      stepLine('sandbox step ended', 'bind')
    ])
    expect(stepsOf(recorded.events.at(-1))).toStrictEqual([
      { step: 'create' },
      { step: 'clone' },
      { step: 'setup', commands: ['true'] },
      { step: 'setup', commands: ['echo ready'] },
      { step: 'bind' }
    ])
    expect(recorded.events.at(-1)?.endedAt).toBeTypeOf('number')
  })

  it('waits for the prebuild of its repository as a step of its own, before the sandbox is created', async () => {
    const url = await createMigratedDatabase()
    const recorded = recordSetupEvents()
    const prebuildDone = Promise.withResolvers<null>()
    await using agent = await openWorkers(url, [{ text: 'Done.' }], {
      originUrl: origin.url,
      setup: ['true'],
      plugins: [recorded.plugin],
      prebuild: {
        version: async () => {
          return 'lockfile-1'
        },
        ensure: async () => {
          await prebuildDone.promise
        }
      }
    })

    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await vi.waitFor(() => {
      expect(stepsOf(recorded.events.at(-1))).toStrictEqual([
        { step: 'prebuild' }
      ])
    })
    prebuildDone.resolve(null)
    await worker.firstTurn

    expect(stepsOf(recorded.events.at(-1)).slice(0, 2)).toStrictEqual([
      { step: 'prebuild' },
      { step: 'create' }
    ])
  })

  it('logs the cause and the duration of a failed step, runs the setup once more on a fresh sandbox, and tells the worker plugins the setup is over', async () => {
    const url = await createMigratedDatabase()
    const recorded = recordSetupEvents()
    await using agent = await openWorkers(url, [{ text: 'Done.' }], {
      originUrl: origin.url,
      setup: ['exit 3'],
      plugins: [recorded.plugin]
    })

    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await worker.firstTurn

    const attempt = [
      stepLine('sandbox step started', 'create'),
      stepLine('sandbox step ended', 'create'),
      stepLine('sandbox step started', 'clone'),
      stepLine('sandbox step ended', 'clone'),
      stepLine('sandbox step started', 'setup', { commands: ['exit 3'] }),
      stepLine('sandbox step failed', 'setup', {
        commands: ['exit 3'],
        failed: true
      })
    ]

    expect(setupStepLines(worker.threadId)).toStrictEqual([
      ...attempt,
      ...attempt
    ])
    expect(recorded.events.at(-1)?.endedAt).toBeTypeOf('number')
    expect(recorded.events.at(-1)?.failure?.step).toBe('setup')
    expect(await liveSandboxKeys()).not.toContain(
      agent.sandboxKey(worker.threadId)
    )
  })

  it('fails the clone step, not the next one, when the clone exits with an error', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'Done.' }], {
      originUrl: `${origin.url}-gone`,
      setup: ['true']
    })

    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await worker.firstTurn

    const failedSteps = setupStepLines(worker.threadId).filter(({ failed }) => {
      return failed
    })

    expect(failedSteps.length).toBeGreaterThan(0)
    expect(
      failedSteps.every(({ step }) => {
        return step === 'clone'
      })
    ).toBe(true)
  })

  it('fails a step past its limit, with the tail of its output', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'Done.' }], {
      originUrl: origin.url,
      setup: ['echo half-way && sleep 10'],
      stepLimitsMs: { setup: 500 }
    })

    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await worker.firstTurn
    const failures = failedStepCauses(worker.threadId)
    const [failure] = failures

    expect(failures).toHaveLength(2)
    expect(failure?.step).toBe('setup')
    expect(failure?.cause).toContain('past its limit')
    expect(failure?.cause).toContain('half-way')
  })

  it('fails the clone past its limit, even when the sandbox lets the stopped command end well', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'Done.' }], {
      originUrl: origin.url,
      setup: ['true'],
      stepLimitsMs: { clone: 1 },
      isDeafToAborts: true
    })

    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await worker.firstTurn
    const failures = failedStepCauses(worker.threadId)
    const pastItsLimit = failures.filter(({ cause }) => {
      return cause.includes('past its limit')
    })

    expect(
      failures.map(({ step }) => {
        return step
      })
    ).toStrictEqual(['clone', 'clone'])
    expect(pastItsLimit).toHaveLength(2)
  })

  it('runs the work when the setup passes on the fresh sandbox', async () => {
    const url = await createMigratedDatabase()
    const tried = `$HOME/tried-${crypto.randomUUID()}`
    await using agent = await openWorkers(url, [{ text: 'Done.' }], {
      originUrl: origin.url,
      setup: [`test -f ${tried} || { touch ${tried}; exit 3; }`]
    })

    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await worker.firstTurn
    const [view] = await agent.viewWorkers()

    expect(failedStepCauses(worker.threadId)).toHaveLength(1)
    expect(view?.sandboxFailure).toBeUndefined()
    expect(await liveSandboxKeys()).toContain(agent.sandboxKey(worker.threadId))
  })

  it('ends the task as blocked, naming the step, when the setup fails on the fresh sandbox too', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'Done.' }], {
      originUrl: origin.url,
      setup: ['exit 3']
    })

    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await worker.firstTurn
    await waitForArchive(agent, worker.threadId)
    const view = await agent.viewWorker(worker.threadId)

    expect(view?.outcome?.value).toBe('blocked')
    expect(view?.outcome?.cause).toContain('setup')
    expect(view?.outcome?.cause).toContain('exit 3')
  })
})

describe('the setup history of a worker sandbox', () => {
  let origin: Awaited<ReturnType<typeof createOrigin>>

  beforeAll(() => {
    return openWorkerTestbed()
  })

  beforeEach(async () => {
    origin = await createOrigin()

    return async () => {
      await origin.destroy()
    }
  })

  it('keeps the steps of its first setup once a wake after a host restart binds its sandbox again', async () => {
    const url = await createMigratedDatabase()
    const options = { originUrl: origin.url, setup: ['true'] }
    const first = await openWorkers(url, [{ text: 'Done.' }], options)
    const worker = await first.workers.startWorker({
      starter: TEST_STARTER,
      repository: REPOSITORY,
      task: 'Say done.'
    })
    await worker.firstTurn
    await first.crash()

    const recorded = recordSetupEvents()
    await using restarted = await openWorkers(url, [{ text: 'Done again.' }], {
      ...options,
      plugins: [recorded.plugin]
    })
    await restarted.workers.messageWorker({
      threadId: worker.threadId,
      sender: TEST_STARTER,
      inputId: 'slack:wake:1',
      message: 'Say it again.'
    })

    await expect
      .poll(() => {
        return recorded.events.at(-1)?.earlierRuns?.length
      })
      .toBe(1)

    const latest = recorded.events.at(-1)

    expect(stepsOf(latest?.earlierRuns?.[0])).toStrictEqual([
      { step: 'create' },
      { step: 'clone' },
      { step: 'setup', commands: ['true'] },
      { step: 'bind' }
    ])
    expect(stepsOf(latest)).toStrictEqual([{ step: 'bind' }])
  })
})
