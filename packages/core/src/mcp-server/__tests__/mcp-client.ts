import { z } from 'zod'
import {
  Client,
  StreamableHTTPClientTransport
} from '@modelcontextprotocol/client'
import { TASKS_EXTENSION_ID } from '@modelcontextprotocol/server/ext/tasks'
import type { OpenMcpServerOptions } from '#/mcp-server/mcp-server.ts'
import { TEST_STARTER } from '#/testing/test-doubles.ts'
import { COLLEAGUE } from '#/workers/__tests__/worker-fixtures.ts'

const MCP_URL = new URL('http://127.0.0.1/mcp')

type McpToken = { secretName: string; value: string; personId: string }

export const STARTER_TOKEN: McpToken = {
  secretName: 'MCP_STARTER_TOKEN',
  value: 'mcp-starter-token-value',
  personId: TEST_STARTER.id
}

export const COLLEAGUE_TOKEN: McpToken = {
  secretName: 'MCP_COLLEAGUE_TOKEN',
  value: 'mcp-colleague-token-value',
  personId: COLLEAGUE.id
}

export const MCP_TOKENS = [STARTER_TOKEN, COLLEAGUE_TOKEN]

type ServedMcp = {
  openMcpServer: (
    options?: OpenMcpServerOptions
  ) => Promise<{ fetch: (request: Request) => Promise<Response> } | undefined>
}

type ConnectOptions = OpenMcpServerOptions & { search?: string }

export async function connectMcpClient(
  { openMcpServer }: ServedMcp,
  token: McpToken,
  { search = '', ...options }: ConnectOptions = {}
) {
  const mcpServer = await openMcpServer(options)

  if (mcpServer === undefined) {
    throw new Error('This Workcell serves no MCP server.')
  }

  const client = new Client({ name: 'test-coding-agent', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(search, MCP_URL), {
      requestInit: { headers: { authorization: `Bearer ${token.value}` } },
      fetch: async (url, init) => {
        return mcpServer.fetch(new Request(url, init))
      }
    })
  )

  return Object.assign(client, {
    [Symbol.asyncDispose]: async () => {
      await client.close()
    }
  })
}

const WIRE_VERSION = '2026-07-28'

type WireRequestParams = {
  method: string
  name: string
  params: Record<string, unknown>
}

export function wireClient(
  { openMcpServer }: ServedMcp,
  token: McpToken,
  search = ''
) {
  let requestId = 0
  const opened = openMcpServer()

  return async ({ method, name, params }: WireRequestParams) => {
    const mcpServer = await opened

    if (mcpServer === undefined) {
      throw new Error('This Workcell serves no MCP server.')
    }

    requestId += 1
    const response = await mcpServer.fetch(
      new Request(new URL(search, MCP_URL), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token.value}`,
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          'mcp-protocol-version': WIRE_VERSION,
          'mcp-method': method,
          'mcp-name': name
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: requestId,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': WIRE_VERSION,
              'io.modelcontextprotocol/clientInfo': {
                name: 'test-coding-agent',
                version: '1.0.0'
              },
              'io.modelcontextprotocol/clientCapabilities': {
                extensions: { [TASKS_EXTENSION_ID]: {} }
              }
            }
          }
        })
      })
    )
    const text = await response.text()
    const json = response.headers
      .get('content-type')
      ?.includes('text/event-stream')
      ? (text
          .split('\n')
          .findLast((line) => {
            return line.startsWith('data:')
          })
          ?.slice('data:'.length) ?? '')
      : text

    return z
      .object({
        result: z.unknown().optional(),
        error: z.object({ code: z.number(), message: z.string() }).optional()
      })
      .parse(JSON.parse(json))
  }
}

const taskSchema = z.looseObject({
  resultType: z.string(),
  taskId: z.string(),
  status: z.string(),
  inputRequests: z.record(z.string(), z.unknown()).optional()
})

type WireCall = ReturnType<typeof wireClient>

export function taskRequest(method: string, taskId: string, more = {}) {
  return { method, name: taskId, params: { taskId, ...more } }
}

export async function startedTask(call: WireCall, request: WireRequestParams) {
  const { result } = await call(request)

  return taskSchema.parse(result)
}

export async function readTask(call: WireCall, taskId: string) {
  const { result, error } = await call(taskRequest('tasks/get', taskId))

  if (error !== undefined) {
    throw new Error(error.message)
  }

  return taskSchema.parse(result)
}

export async function taskStatusOf(call: WireCall, taskId: string) {
  const task = await readTask(call, taskId)

  return task.status
}

async function openWaitIdOf(call: WireCall, taskId: string) {
  const { inputRequests = {} } = await readTask(call, taskId)
  const [waitId] = Object.keys(inputRequests)

  return z.string().parse(waitId)
}

const GO_ON = { action: 'accept', content: { answer: 'Go on.' } }

export async function answerTask(
  call: WireCall,
  taskId: string,
  response: object = GO_ON
) {
  const waitId = await openWaitIdOf(call, taskId)

  return call(
    taskRequest('tasks/update', taskId, {
      inputResponses: { [waitId]: response }
    })
  )
}
