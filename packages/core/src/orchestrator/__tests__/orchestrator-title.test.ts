import { beforeAll, describe, expect, it } from 'vitest'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { HOST_USER } from '#/host/access.ts'
import {
  askOrchestrator,
  openWorkers,
  openWorkerTestbed,
  ORCHESTRATOR_THREAD,
  TEST_THREAD_TITLE
} from '#/workers/__tests__/worker-testbed.ts'

type OpenedWorkers = Awaited<ReturnType<typeof openWorkers>>

async function titleOfThread(agent: OpenedWorkers) {
  const entry = await agent.host.sessions.get({
    user: HOST_USER,
    threadId: ORCHESTRATOR_THREAD
  })

  return entry?.title
}

describe('the title of an orchestrator thread', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('comes from its first message, next to the turn', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])

    await askOrchestrator(agent, { message: 'Take TASK-7.' })

    await expect
      .poll(() => {
        return titleOfThread(agent)
      })
      .toBe(TEST_THREAD_TITLE)
  })

  it('stays unset when the project turns titles off', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }], {
      orchestratorTitle: null
    })

    await askOrchestrator(agent, { message: 'Take TASK-7.' })

    expect(await titleOfThread(agent)).toBeUndefined()
  })
})
