import { beforeAll, describe, expect, it } from 'vitest'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import { REPOSITORY, toolResults } from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed,
  runWorkerThenCrash,
  testbedHostFree
} from '#/workers/__tests__/worker-testbed.ts'

const WRITE_THE_FILE = {
  toolCalls: [
    {
      name: 'write_file',
      input: { path: 'kept.md', content: 'kept while stopped\n' }
    }
  ]
}

const READ_THE_FILE = {
  toolCalls: [{ name: 'read_file', input: { path: 'kept.md' } }]
}

const TASK = { repository: REPOSITORY, task: 'Write a file.' }

async function liveSandboxIds() {
  const sandboxes = await testbedHostFree().list()

  return new Set(
    sandboxes.map(({ id }) => {
      return id
    })
  )
}

async function stopTheSandboxSince(before: ReadonlySet<string>) {
  const live = await liveSandboxIds()
  const [sandboxId] = live.difference(before)

  if (sandboxId === undefined) {
    throw new Error('The worker started no sandbox.')
  }

  testbedHostFree().stop(sandboxId)

  return sandboxId
}

async function isRunning(sandboxId: string) {
  const sandboxes = await testbedHostFree().list()

  return sandboxes.find(({ id }) => {
    return id === sandboxId
  })?.isRunning
}

describe('a worker whose sandbox stopped', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('restarts it before its next turn, with its files', async () => {
    const url = await createMigratedDatabase()
    const before = await liveSandboxIds()
    await using agent = await openWorkers(url, [
      WRITE_THE_FILE,
      { text: 'Written.' },
      READ_THE_FILE,
      { text: 'Read.' }
    ])
    const worker = await agent.workers.startWorker({
      starter: TEST_STARTER,
      ...TASK
    })
    await worker.firstTurn
    const sandboxId = await stopTheSandboxSince(before)

    await using session = await agent.host.open(agent.harness, {
      user: TEST_STARTER,
      threadId: worker.threadId
    })
    await session.send('Read the file.')

    expect(toolResults(await session.transcript())).toContain(
      'kept while stopped'
    )
    await expect(isRunning(sandboxId)).resolves.toBe(true)
  })

  it('restarts it after a host restart, with its files', async () => {
    const url = await createMigratedDatabase()
    const before = await liveSandboxIds()
    const { threadId } = await runWorkerThenCrash(
      url,
      [WRITE_THE_FILE, { text: 'Written.' }],
      TASK
    )
    const sandboxId = await stopTheSandboxSince(before)

    await using restarted = await openWorkers(url, [
      READ_THE_FILE,
      { text: 'Read.' }
    ])
    await using session = await restarted.host.open(restarted.harness, {
      user: TEST_STARTER,
      threadId
    })
    await session.send('Read the file.')

    expect(toolResults(await session.transcript())).toContain(
      'kept while stopped'
    )
    await expect(isRunning(sandboxId)).resolves.toBe(true)
  })
})
