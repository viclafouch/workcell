import { beforeAll, describe, expect, it } from 'vitest'
import type { Transport } from '@modelcontextprotocol/client'
import type { FakeResponseStep } from '@tanstack/ai/testing'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import {
  skillFiles,
  startSkillServer
} from '#/skills/__tests__/skill-server.ts'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import { REPOSITORY } from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'

const OPS_SKILL_FILES = {
  ...skillFiles(),
  'ops/start/SKILL.md':
    '---\nname: start\ndescription: Take a ticket to a pull request.\n---\n\n# Start\n'
}

function answeringOnRelease(connect: () => Transport) {
  const release = Promise.withResolvers<null>()
  let isAsked = false

  return {
    connect: () => {
      const transport = connect()
      const start = transport.start.bind(transport)
      transport.start = async () => {
        isAsked = true
        await release.promise
        await start()
      }

      return transport
    },
    isAsked: () => {
      return isAsked
    },
    release: () => {
      release.resolve(null)
    }
  }
}

describe('a worker on an entry skill of a skills server', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('starts from that skill', async () => {
    const firstMessages: string[] = []
    const server = await startSkillServer({ files: OPS_SKILL_FILES })
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [
        ({ request }) => {
          firstMessages.push(JSON.stringify(request.messages))

          return { text: 'On it.' }
        }
      ],
      { skillServers: [{ prefix: 'team', server: server.connect }] }
    )

    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'TASK-1',
      entrySkill: 'ops:start'
    })
    await worker.firstTurn

    expect(firstMessages.join('\n')).toContain(
      'Use the ops:start skill: TASK-1'
    )
  })

  it('starts from that skill when its server answers after the worker opens', async () => {
    const firstMessages: string[] = []
    const server = await startSkillServer({ files: OPS_SKILL_FILES })
    const slowServer = answeringOnRelease(server.connect)
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [
        ({ request }) => {
          firstMessages.push(JSON.stringify(request.messages))

          return { text: 'On it.' }
        }
      ],
      { skillServers: [{ prefix: 'team', server: slowServer.connect }] }
    )

    const starting = agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'TASK-1',
      entrySkill: 'ops:start'
    })

    await expect.poll(slowServer.isAsked).toBe(true)

    slowServer.release()
    const worker = await starting
    await worker.firstTurn

    expect(firstMessages.join('\n')).toContain(
      'Use the ops:start skill: TASK-1'
    )
  })

  it('keeps the task of that skill across a host crash, and runs the skill once', async () => {
    const firstMessages: string[] = []
    const record: FakeResponseStep = ({ request }) => {
      firstMessages.push(JSON.stringify(request.messages))

      return { text: 'On it.' }
    }
    const server = await startSkillServer({ files: OPS_SKILL_FILES })
    const skillServers = [{ prefix: 'team', server: server.connect }]
    const task = {
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'TASK-1',
      entrySkill: 'ops:start',
      inputId: 'ticket-1'
    }
    const url = await createMigratedDatabase()
    const first = await openWorkers(url, [record], { skillServers })
    const started = await first.workers.startWorker(task)
    await started.firstTurn
    await first.crash()

    await using restarted = await openWorkers(url, [record], { skillServers })
    const resumed = await restarted.workers.startWorker(task)

    expect(resumed).toMatchObject({
      threadId: started.threadId,
      isNew: false
    })
    expect(
      firstMessages.filter((messages) => {
        return messages.includes('Use the ops:start skill: TASK-1')
      })
    ).toHaveLength(1)
  })

  it('refuses to start on a skill it lacks, names the skill, and leaves its ticket free', async () => {
    const server = await startSkillServer({ files: OPS_SKILL_FILES })
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [], {
      skillServers: [{ prefix: 'team', server: server.connect }]
    })

    await expect(
      agent.workers.startWorker({
        repository: REPOSITORY,
        starter: TEST_STARTER,
        task: 'TASK-1',
        entrySkill: 'ops:missing',
        inputId: 'ticket-1'
      })
    ).rejects.toThrow('ops:missing')
    await expect(agent.workers.takenInputIds()).resolves.toStrictEqual(
      new Set()
    )
    await expect(agent.workers.listWorkers()).resolves.toStrictEqual([])
  })
})
