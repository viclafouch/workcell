import { vi } from 'vitest'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { toolResultText } from '#/testing/tool-result-text.ts'
import { REPOSITORY } from '#/workers/__tests__/worker-fixtures.ts'
import type { openWorkers } from '#/workers/__tests__/worker-testbed.ts'
import type { connectMcpClient } from './mcp-client.ts'

type Agent = Awaited<ReturnType<typeof openWorkers>>

type McpClient = Awaited<ReturnType<typeof connectMcpClient>>

export type BoardStub = { reads: number }

export type CaseParams = { agent: Agent; client: McpClient; board: BoardStub }

const openWaitSchema = z.object({
  workers: z.tuple([
    z.object({
      waits: z.tuple([z.object({ waitId: z.string(), kind: z.string() })])
    })
  ])
})

const alphaSchema = z.object({ worker: z.object({ name: z.literal('Alpha') }) })

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
}

export const ORCHESTRATOR_REPLY = 'The login lives in the auth folder.'

export function consoleStub(board: BoardStub) {
  return (server: McpServer) => {
    server.registerTool(
      'get_board',
      {
        title: 'Show the board',
        description: 'Show a person the board of the console.',
        inputSchema: z.strictObject({}),
        outputSchema: z.object({ capacity: z.number() }),
        annotations: READ_ONLY
      },
      () => {
        board.reads += 1

        return {
          content: [{ type: 'text', text: 'Two places.' }],
          structuredContent: { capacity: 2 }
        }
      }
    )
    server.registerTool(
      'get_worker',
      {
        title: 'Show a worker',
        description: 'Show a person the panel of one worker.',
        inputSchema: z.strictObject({
          worker: z.string().describe('The name of the worker.')
        }),
        outputSchema: z.object({ name: z.string() }),
        annotations: READ_ONLY
      },
      ({ worker }) => {
        board.reads += 1

        return {
          content: [{ type: 'text', text: worker }],
          structuredContent: { name: worker }
        }
      }
    )
  }
}

const WAIT_ON_A_BUSY_MACHINE = { timeout: 10_000 }

function modelCallsReach(agent: Agent, count: number) {
  return vi.waitFor(() => {
    if (agent.model.state.callCount < count) {
      throw new Error(`${agent.model.state.callCount} model calls of ${count}`)
    }
  }, WAIT_ON_A_BUSY_MACHINE)
}

function openWaitOf(client: McpClient) {
  return vi.waitFor(async () => {
    const listed = await client.callTool({
      name: 'list_workers',
      arguments: {}
    })
    const { workers } = openWaitSchema.parse(listed.structuredContent)

    return workers[0].waits[0]
  }, WAIT_ON_A_BUSY_MACHINE)
}

function isAlpha(structuredContent: unknown) {
  return alphaSchema.safeParse(structuredContent).success
}

export const CASES = new Map<string, (params: CaseParams) => Promise<boolean>>([
  [
    'get_orchestrator_status',
    async ({ client }) => {
      const result = await client.callTool({
        name: 'get_orchestrator_status',
        arguments: {}
      })

      return (
        result.isError !== true && toolResultText(result).includes('"status"')
      )
    }
  ],
  [
    'ask_orchestrator',
    async ({ client, agent }) => {
      const calls = agent.model.state.callCount
      const result = await client.callTool({
        name: 'ask_orchestrator',
        arguments: { message: 'Where is the login?' }
      })

      return (
        result.isError !== true &&
        toolResultText(result).includes(ORCHESTRATOR_REPLY) &&
        agent.model.state.callCount === calls + 1
      )
    }
  ],
  [
    'answer_orchestrator',
    async ({ client }) => {
      const result = await client.callTool({
        name: 'answer_orchestrator',
        arguments: { decisions: [{ waitId: 'wait-gone', approved: true }] }
      })

      return (
        result.isError === true &&
        toolResultText(result).includes('not open: wait-gone')
      )
    }
  ],
  [
    'stop_orchestrator',
    async ({ client }) => {
      const result = await client.callTool({
        name: 'stop_orchestrator',
        arguments: {}
      })

      return result.isError !== true
    }
  ],
  [
    'list_workers',
    async ({ client }) => {
      const result = await client.callTool({
        name: 'list_workers',
        arguments: {}
      })

      return z
        .object({ liveCount: z.literal(0), freePlaces: z.literal(1) })
        .safeParse(result.structuredContent).success
    }
  ],
  [
    'get_board',
    async ({ client, board }) => {
      const { reads } = board
      const result = await client.callTool({ name: 'get_board', arguments: {} })

      return (
        board.reads === reads + 1 &&
        z.object({ capacity: z.literal(2) }).safeParse(result.structuredContent)
          .success
      )
    }
  ],
  [
    'get_worker',
    async ({ client }) => {
      const result = await client.callTool({
        name: 'get_worker',
        arguments: { worker: 'Alpha' }
      })

      return z
        .object({ name: z.literal('Alpha') })
        .safeParse(result.structuredContent).success
    }
  ],
  [
    'start_worker',
    async ({ client, agent }) => {
      const calls = agent.model.state.callCount
      const result = await client.callTool({
        name: 'start_worker',
        arguments: {
          repository: REPOSITORY,
          task: 'Read the README.',
          subject: 'readme'
        }
      })
      await modelCallsReach(agent, calls + 1)

      return isAlpha(result.structuredContent)
    }
  ],
  [
    'answer_worker',
    async ({ client, agent }) => {
      const calls = agent.model.state.callCount
      const wait = await openWaitOf(client)
      const result = await client.callTool({
        name: 'answer_worker',
        arguments: { name: 'Alpha', waitId: wait.waitId, answer: 'Yes.' }
      })
      await modelCallsReach(agent, calls + 1)

      return (
        wait.kind === 'question' &&
        z
          .object({ answered: z.literal(true) })
          .safeParse(result.structuredContent).success
      )
    }
  ],
  [
    'message_worker',
    async ({ client, agent }) => {
      const calls = agent.model.state.callCount
      const result = await client.callTool({
        name: 'message_worker',
        arguments: { name: 'Alpha', message: 'Add the tests.' }
      })
      await modelCallsReach(agent, calls + 1)

      return isAlpha(result.structuredContent)
    }
  ],
  [
    'stop_worker',
    async ({ client }) => {
      const result = await client.callTool({
        name: 'stop_worker',
        arguments: { name: 'Alpha' }
      })

      return result.isError !== true && isAlpha(result.structuredContent)
    }
  ]
])
