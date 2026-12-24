import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { mcpServerCard } from '#/mcp-server/server-card.ts'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import {
  bash,
  REPOSITORY,
  SPENT_AFTER_ONE_CALL
} from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'
import {
  COLLEAGUE_TOKEN,
  connectMcpClient,
  STARTER_TOKEN,
  textOf,
  wireClient
} from './mcp-client.ts'

const CLIENT_INSTRUCTIONS_CUT = 4096

describe('the MCP server of the host', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('lists the live workers to an allowed starter, with no model call', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Fix the login.',
      subject: 'login fix'
    })
    await worker.firstTurn
    const modelCalls = agent.model.state.callCount
    await using client = await connectMcpClient(agent, STARTER_TOKEN)

    const result = await client.callTool({
      name: 'list_workers',
      arguments: {}
    })

    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({
      liveCount: 1,
      workers: [
        {
          name: 'Alpha',
          repository: REPOSITORY,
          subject: 'login fix',
          phase: 'idle',
          status: 'Asleep'
        }
      ],
      finished: [],
      queue: [],
      you: { isAllowedStarter: true }
    })
    expect(agent.model.state.callCount).toBe(modelCalls)
  })

  it('shows the reply a worker sleeps on as a wait, and wakes the worker with the answer to it', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [
      { text: 'I read it. May I close the task?' },
      { text: 'Closed.' }
    ])
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Read the README.'
    })
    await worker.firstTurn
    await using client = await connectMcpClient(agent, STARTER_TOKEN)

    const listed = await client.callTool({
      name: 'list_workers',
      arguments: {}
    })
    const [{ waits }] = z
      .object({
        workers: z.tuple([
          z.object({
            waits: z.tuple([
              z.object({
                waitId: z.string(),
                kind: z.string(),
                message: z.string()
              })
            ])
          })
        ])
      })
      .parse(listed.structuredContent).workers
    const answer = await client.callTool({
      name: 'answer_worker',
      arguments: { name: 'Alpha', waitId: waits[0].waitId, answer: 'Yes.' }
    })

    await expect
      .poll(() => {
        return agent.model.state.callCount
      })
      .toBe(2)

    expect(waits).toMatchObject([
      { kind: 'question', message: 'I read it. May I close the task?' }
    ])
    expect(answer.structuredContent).toMatchObject({
      worker: { name: 'Alpha' },
      answered: true
    })
  })

  it('lists no write on a worker to a caller who is not an allowed starter, and starts nothing when one calls it anyway', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [])
    await using client = await connectMcpClient(agent, COLLEAGUE_TOKEN)

    const { tools } = await client.listTools()
    const call = client.callTool({
      name: 'start_worker',
      arguments: {
        repository: REPOSITORY,
        task: 'Fix the login.',
        subject: 'login fix'
      }
    })

    expect(
      tools.map(({ name }) => {
        return name
      })
    ).not.toContain('start_worker')
    await expect(call).rejects.toThrow('Tool start_worker not found')
    await expect(agent.workers.listWorkers()).resolves.toStrictEqual([])
    expect(agent.model.state.callCount).toBe(0)
  })

  it('starts a worker for an allowed starter, gives its budget, and starts one worker when the call comes again after a broken stream', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [{ text: 'On it.' }])
    await using client = await connectMcpClient(agent, STARTER_TOKEN)
    const start = {
      name: 'start_worker',
      arguments: {
        repository: REPOSITORY,
        task: 'Fix the login.',
        subject: 'login fix'
      }
    }

    const first = await client.callTool(start)
    const again = await client.callTool(start)

    expect(first.structuredContent).toMatchObject({
      worker: { name: 'Alpha', repository: REPOSITORY, subject: 'login fix' },
      isNew: true,
      budgetUsd: 100
    })
    expect(
      z.object({ next: z.string() }).parse(first.structuredContent).next
    ).toContain('list of workers')
    expect(again.structuredContent).toStrictEqual({
      ...z.looseObject({}).parse(first.structuredContent),
      isNew: false
    })
    await expect(agent.workers.listWorkers()).resolves.toMatchObject([
      { name: 'Alpha', starterId: TEST_STARTER.id }
    ])
  })

  it('messages and stops a worker for an allowed starter, and names the live workers for a worker it does not know', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [
      { text: 'On it.' },
      { text: 'Done with the tests too.' }
    ])
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Fix the login.',
      subject: 'login fix'
    })
    await worker.firstTurn
    await using client = await connectMcpClient(agent, STARTER_TOKEN)

    const unknown = await client.callTool({
      name: 'message_worker',
      arguments: { name: 'Zulu', message: 'Add the tests.' }
    })
    const stop = await client.callTool({
      name: 'stop_worker',
      arguments: { name: 'Alpha' }
    })
    const message = await client.callTool({
      name: 'message_worker',
      arguments: { name: 'alpha', message: 'Add the tests.' }
    })

    await expect
      .poll(() => {
        return agent.model.state.callCount
      })
      .toBe(2)

    expect(unknown.isError).toBe(true)
    expect(textOf(unknown)).toContain(
      'unknown_worker: No live worker is named Zulu. The live workers: Alpha.'
    )
    expect(message.structuredContent).toMatchObject({
      worker: { name: 'Alpha' }
    })
    expect(stop.structuredContent).toMatchObject({
      worker: { name: 'Alpha' },
      stopped: false
    })
    expect(JSON.stringify([message, stop])).toContain('"next"')
  })

  it('shows the budget stop of a worker in list_workers, and goes on after the answer of an allowed starter', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(
      url,
      [bash('git init --quiet'), { text: 'Done.' }],
      { limits: SPENT_AFTER_ONE_CALL }
    )
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Start a repository.'
    })
    await worker.firstTurn
    await using client = await connectMcpClient(agent, STARTER_TOKEN)

    const listed = await client.callTool({
      name: 'list_workers',
      arguments: {}
    })
    const [{ waits }] = z
      .object({
        workers: z.tuple([
          z.object({
            waits: z.array(
              z.object({
                waitId: z.string(),
                kind: z.string(),
                message: z.string().optional()
              })
            )
          })
        ])
      })
      .parse(listed.structuredContent).workers
    const answer = await client.callTool({
      name: 'answer_worker',
      arguments: {
        name: 'Alpha',
        waitId: waits[0]?.waitId,
        answer: 'Go on.'
      }
    })

    await expect
      .poll(() => {
        return agent.model.state.callCount
      })
      .toBe(2)

    expect(waits).toMatchObject([{ kind: 'human' }])
    expect(waits[0]?.message).toContain('Alpha used its budget')
    expect(answer.structuredContent).toMatchObject({
      worker: { name: 'Alpha' },
      answered: true,
      next: 'Alpha goes on with your answer. Follow it in the list of workers.'
    })
  })
})

describe('what a client learns of the MCP server', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('tells a client what the server is for and how its tools fit together, within what a client shows of server instructions', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [])
    await using client = await connectMcpClient(agent, STARTER_TOKEN)

    const instructions = z.string().parse(client.getInstructions())

    expect(instructions.length).toBeGreaterThan(0)
    expect(instructions.length).toBeLessThanOrEqual(CLIENT_INSTRUCTIONS_CUT)
    expect(instructions.split('\n')[0]).toContain('coding agents')
    expect(instructions).toContain('answer_worker')
  })

  it('gives the same identity and protocol versions in its server card and in server/discover, and no project name', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [])
    const discover = await wireClient(
      agent,
      STARTER_TOKEN
    )({ method: 'server/discover', name: '', params: {} })

    const card = mcpServerCard(new URL('http://127.0.0.1:4100/mcp'))

    const { supportedVersions } = z
      .object({ supportedVersions: z.array(z.string()) })
      .parse(discover.result)

    expect(card.remotes[0]?.supportedProtocolVersions).toStrictEqual([
      ...supportedVersions,
      '2025-11-25'
    ])
    expect(discover.result).toMatchObject({
      _meta: {
        'io.modelcontextprotocol/serverInfo': {
          name: card.name,
          version: card.version
        }
      }
    })
    expect(JSON.stringify(card)).not.toContain(REPOSITORY)
    expect(card.remotes).toMatchObject([
      { type: 'streamable-http', url: 'http://127.0.0.1:4100/mcp' }
    ])
  })

  it('refuses an argument it does not know, and starts nothing', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [])
    await using client = await connectMcpClient(agent, STARTER_TOKEN)

    const result = await client.callTool({
      name: 'start_worker',
      arguments: {
        repository: REPOSITORY,
        task: 'Fix the login.',
        subject: 'login fix',
        branch: 'login-fix'
      }
    })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('must NOT have additional properties')
    await expect(agent.workers.listWorkers()).resolves.toStrictEqual([])
  })

  it('names the open waits of a worker when it gets a wait it does not know', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [bash('git init --quiet')], {
      limits: SPENT_AFTER_ONE_CALL
    })
    const worker = await agent.workers.startWorker({
      repository: REPOSITORY,
      starter: TEST_STARTER,
      task: 'Start a repository.'
    })
    await worker.firstTurn
    await using client = await connectMcpClient(agent, STARTER_TOKEN)

    const result = await client.callTool({
      name: 'answer_worker',
      arguments: { name: 'Alpha', waitId: 'wait-gone', answer: 'Go on.' }
    })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain(
      'unknown_wait: Alpha has no open wait wait-gone. Its open waits: interrupt-'
    )
  })

  it('serves a view of the console to the same callers, and leaves out a tool of the console it does not know', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [])
    await using client = await connectMcpClient(agent, COLLEAGUE_TOKEN, {
      consoleApp: (server) => {
        server.registerTool(
          'get_board',
          { description: 'Show the board.' },
          () => {
            return { content: [{ type: 'text', text: 'Two workers.' }] }
          }
        )
        server.registerTool(
          'show_time',
          { description: 'Show the time of the host.' },
          () => {
            return { content: [{ type: 'text', text: 'Noon.' }] }
          }
        )
      }
    })

    const { tools } = await client.listTools()
    const names = tools.map(({ name }) => {
      return name
    })
    const result = await client.callTool({ name: 'get_board', arguments: {} })

    expect(names).toStrictEqual(
      expect.arrayContaining(['list_workers', 'get_board'])
    )
    expect(names).not.toContain('show_time')
    expect(textOf(result)).toBe('Two workers.')
  })
})
