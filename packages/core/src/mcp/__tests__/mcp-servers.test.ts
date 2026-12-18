import { http, HttpResponse } from 'msw/http'
import { setupServer } from 'msw/node'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { DISCOVERY_TOOL_NAME, toolDefinition } from '@tanstack/ai'
import { createHarnessHost } from '@tanstack/ai-harness'
import { createMCPServer } from '@tanstack/ai-mcp/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText, type FakeResponseStep } from '@tanstack/ai/testing'
import { McpSecretMissingError, mcpServers } from '#/mcp/mcp-servers.ts'
import { createHostFreeSandbox } from '#/testing/host-free-sandbox.ts'
import { execInWorkspace } from '#/testing/sandbox-exec.ts'
import { SILENT_HOST_LOGGER, TEST_STARTER } from '#/testing/test-doubles.ts'
import {
  defineTestWorker,
  runWorkerToolCall,
  type ToolCall
} from '#/testing/tool-call.ts'

const TRACKER_URL = 'https://mcp.tracker.test/mcp'

const TRACKER_TOKEN = 'tracker-token-value'

const TRACKER_SECRET = 'TRACKER_TOKEN'

type ServerCall = { tool: string; input: unknown }

const trackerCalls: ServerCall[] = []

let callStarted: PromiseWithResolvers<null>

let callAnswer: Promise<null>

async function answerCall(call: ServerCall) {
  trackerCalls.push(call)
  callStarted.resolve(null)
  await callAnswer
}

const fakeTracker = createMCPServer({
  name: 'tracker',
  version: '1.0.0',
  tools: [
    toolDefinition({
      name: 'get_ticket',
      description: 'Read a ticket of the tracker.',
      inputSchema: z.object({ id: z.string() }),
      metadata: { annotations: { readOnlyHint: true } }
    }).server(async (input) => {
      await answerCall({ tool: 'get_ticket', input })

      return { title: `The ticket ${input.id}` }
    }),
    toolDefinition({
      name: 'close_ticket',
      description: 'Close a ticket of the tracker.',
      inputSchema: z.object({ id: z.string() })
    }).server(async (input) => {
      await answerCall({ tool: 'close_ticket', input })

      return { closed: input.id }
    })
  ]
})

const TRACKER = {
  servers: {
    tracker: { url: TRACKER_URL, secretName: TRACKER_SECRET, trusted: true }
  },
  secrets: { [TRACKER_SECRET]: TRACKER_TOKEN },
  unruledWrite: 'deny'
} as const

const UNTRUSTED_TRACKER = {
  ...TRACKER,
  servers: { tracker: { ...TRACKER.servers.tracker, trusted: false } }
} as const

const BROKEN_URL = 'https://mcp.broken.test/mcp'

const network = setupServer(
  http.all(BROKEN_URL, () => {
    return new HttpResponse(null, { status: 503 })
  }),
  http.all(TRACKER_URL, ({ request }) => {
    if (request.headers.get('authorization') !== `Bearer ${TRACKER_TOKEN}`) {
      return new HttpResponse(null, { status: 401 })
    }

    return fakeTracker.fetch(request)
  })
)

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

const ALLOWED_CLOSE = {
  ...TRACKER,
  servers: {
    tracker: { ...TRACKER.servers.tracker, allow: ['close_ticket'] }
  }
}

function openWorker(
  persistence: ReturnType<typeof memoryPersistence>,
  responses: FakeResponseStep[]
) {
  const model = fakeText()
  model.setResponses(responses)
  const host = createHarnessHost({ persistence, logger: SILENT_HOST_LOGGER })
  const worker = defineTestWorker({
    host,
    model,
    hostFree,
    plugins: mcpServers(ALLOWED_CLOSE)
  })

  return { host, model, worker }
}

const RESTART = { threadId: 'mcp-restart', inputId: 'call-again' }

async function stopTheHostDuringTheCall(
  persistence: ReturnType<typeof memoryPersistence>,
  toolCall: ToolCall
) {
  const answer = Promise.withResolvers<null>()
  callAnswer = answer.promise
  const stopped = openWorker(persistence, [
    { toolCalls: [{ name: DISCOVERY_TOOL_NAME, input: { query: 'ticket' } }] },
    { toolCalls: [toolCall] }
  ])
  const session = await stopped.host.open(stopped.worker, {
    threadId: RESTART.threadId,
    user: TEST_STARTER
  })
  await session.setPluginSetting({ key: 'mode', value: 'bypass' })
  const turn = session.send('Work on the ticket.', {
    inputId: RESTART.inputId
  })
  await callStarted.promise
  const closing = stopped.host.close({ recoverable: true })
  answer.resolve(null)
  await closing
  await Promise.allSettled([turn])
}

async function reopenAfterTheRestart(
  persistence: ReturnType<typeof memoryPersistence>
) {
  const modelMessages: string[] = []
  const restarted = openWorker(persistence, [
    ({ request }) => {
      modelMessages.push(JSON.stringify(request.messages))

      return { text: 'Done.' }
    }
  ])
  await using reopened = await restarted.host.open(restarted.worker, {
    threadId: RESTART.threadId,
    user: TEST_STARTER
  })
  const settlement = await reopened.settled({ inputId: RESTART.inputId })
  await restarted.host.close()

  return { settlement, modelContext: modelMessages.join('\n') }
}

describe('mcpServers', () => {
  beforeAll(async () => {
    network.listen({ onUnhandledFrame: 'error' })
    hostFree = await createHostFreeSandbox()

    return async () => {
      network.close()
      await hostFree.destroy()
    }
  })

  beforeEach(() => {
    trackerCalls.length = 0
    callStarted = Promise.withResolvers()
    callAnswer = Promise.resolve(null)
  })

  it('lets a worker call a tool of a server that one config entry declares, with the token of the secret it names', async () => {
    const { result } = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_get_ticket', input: { id: 'TASK-1' } },
      secrets: TRACKER.secrets,
      search: 'ticket',
      plugins: mcpServers(TRACKER)
    })

    expect(trackerCalls).toStrictEqual([
      { tool: 'get_ticket', input: { id: 'TASK-1' } }
    ])
    expect(result).toContain('The ticket TASK-1')
  })

  it('gives the model no tool of a server and no list of their names, until it finds one by search', async () => {
    const { modelTools, modelToolText, result } = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_get_ticket', input: { id: 'TASK-2' } },
      secrets: TRACKER.secrets,
      search: 'read a ticket',
      plugins: mcpServers(TRACKER)
    })

    expect(modelTools).toContain(DISCOVERY_TOOL_NAME)
    expect(modelToolText).not.toContain('tracker_get_ticket')
    expect(result).toContain('tracker_get_ticket')
    expect(trackerCalls).toStrictEqual([
      { tool: 'get_ticket', input: { id: 'TASK-2' } }
    ])
  })

  it('keeps only the tools of the allow list of a server', async () => {
    const { result } = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_close_ticket', input: { id: 'TASK-3' } },
      secrets: TRACKER.secrets,
      search: 'ticket',
      plugins: mcpServers({
        ...TRACKER,
        servers: {
          tracker: { ...TRACKER.servers.tracker, tools: ['get_ticket'] }
        }
      })
    })

    expect(result).toContain('tracker_get_ticket')
    expect(result).not.toContain('Close a ticket')
    expect(trackerCalls).toStrictEqual([])
  })

  it('refuses a worker a tool that is not read-only and that the distribution does not allow, with its cause', async () => {
    const { result } = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_close_ticket', input: { id: 'TASK-4' } },
      secrets: TRACKER.secrets,
      search: 'close ticket',
      mode: 'bypass',
      plugins: mcpServers(TRACKER)
    })

    expect(result).toContain(
      'tracker_close_ticket may change data on tracker, and the distribution does not allow it'
    )
    expect(trackerCalls).toStrictEqual([])
  })

  it('lets a worker call a tool that is not read-only once the distribution allows it', async () => {
    await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_close_ticket', input: { id: 'TASK-5' } },
      secrets: TRACKER.secrets,
      search: 'close ticket',
      mode: 'bypass',
      plugins: mcpServers({
        ...TRACKER,
        servers: {
          tracker: { ...TRACKER.servers.tracker, allow: ['close_ticket'] }
        }
      })
    })

    expect(trackerCalls).toStrictEqual([
      { tool: 'close_ticket', input: { id: 'TASK-5' } }
    ])
  })

  it('asks the person before the orchestrator calls a tool that is not read-only and that the distribution does not allow', async () => {
    const { asked } = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_close_ticket', input: { id: 'TASK-6' } },
      secrets: TRACKER.secrets,
      search: 'close ticket',
      plugins: mcpServers({ ...TRACKER, unruledWrite: 'ask' })
    })

    expect(asked).toBe(true)
    expect(trackerCalls).toStrictEqual([])
  })

  it('runs a read-only tool for the orchestrator with no question', async () => {
    const { asked } = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_get_ticket', input: { id: 'TASK-7' } },
      secrets: TRACKER.secrets,
      search: 'read ticket',
      plugins: mcpServers({ ...TRACKER, unruledWrite: 'ask' })
    })

    expect(asked).toBe(false)
    expect(trackerCalls).toStrictEqual([
      { tool: 'get_ticket', input: { id: 'TASK-7' } }
    ])
  })

  it('refuses a worker the tool that a server it does not trust calls read-only', async () => {
    const { result } = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_get_ticket', input: { id: 'TASK-12' } },
      secrets: TRACKER.secrets,
      search: 'read ticket',
      mode: 'bypass',
      plugins: mcpServers(UNTRUSTED_TRACKER)
    })

    expect(result).toContain('tracker_get_ticket may change data on tracker')
    expect(trackerCalls).toStrictEqual([])
  })

  it('asks the person before the orchestrator calls the tool that a server it does not trust calls read-only', async () => {
    const { asked } = await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_get_ticket', input: { id: 'TASK-13' } },
      secrets: TRACKER.secrets,
      search: 'read ticket',
      plugins: mcpServers({ ...UNTRUSTED_TRACKER, unruledWrite: 'ask' })
    })

    expect(asked).toBe(true)
    expect(trackerCalls).toStrictEqual([])
  })

  it('keeps the tools of the other servers when one server fails to connect', async () => {
    await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_get_ticket', input: { id: 'TASK-8' } },
      secrets: TRACKER.secrets,
      search: 'read ticket',
      plugins: mcpServers({
        ...TRACKER,
        servers: { broken: { url: BROKEN_URL }, ...TRACKER.servers }
      })
    })

    expect(trackerCalls).toStrictEqual([
      { tool: 'get_ticket', input: { id: 'TASK-8' } }
    ])
  })

  it('refuses to start when a server names a secret that the host does not hold', () => {
    expect(() => {
      return mcpServers({ ...TRACKER, secrets: {} })
    }).toThrow(
      new McpSecretMissingError({
        server: 'tracker',
        secretName: TRACKER_SECRET
      })
    )
  })

  it('calls a read-only tool again after a host restart during the call, and the turn goes on', async () => {
    const persistence = memoryPersistence()
    await stopTheHostDuringTheCall(persistence, {
      name: 'tracker_get_ticket',
      input: { id: 'TASK-9' }
    })

    const { settlement, modelContext } =
      await reopenAfterTheRestart(persistence)

    expect(settlement).toMatchObject({ outcome: 'completed' })
    expect(trackerCalls).toStrictEqual([
      { tool: 'get_ticket', input: { id: 'TASK-9' } },
      { tool: 'get_ticket', input: { id: 'TASK-9' } }
    ])
    expect(modelContext).toContain('The ticket TASK-9')
  })

  it('never calls a tool that changes data again after a host restart during the call, and tells the model', async () => {
    const persistence = memoryPersistence()
    await stopTheHostDuringTheCall(persistence, {
      name: 'tracker_close_ticket',
      input: { id: 'TASK-10' }
    })

    const { settlement, modelContext } =
      await reopenAfterTheRestart(persistence)

    expect(settlement).toMatchObject({ outcome: 'completed' })
    expect(trackerCalls).toStrictEqual([
      { tool: 'close_ticket', input: { id: 'TASK-10' } }
    ])
    expect(modelContext).toContain('The tool may or may not have run.')
  })

  it('leaves no token of a server in the environment or the files of the sandbox of a worker that called it', async () => {
    await runWorkerToolCall({
      hostFree,
      toolCall: { name: 'tracker_get_ticket', input: { id: 'TASK-11' } },
      secrets: TRACKER.secrets,
      search: 'read ticket',
      plugins: mcpServers(TRACKER)
    })

    const environment = await execInWorkspace(hostFree.sandbox, 'env')
    const filesWithTheToken = await execInWorkspace(
      hostFree.sandbox,
      `grep -rl ${TRACKER_TOKEN} "$HOME" . || true`
    )

    expect(trackerCalls).toHaveLength(1)
    expect(environment).not.toContain(TRACKER_TOKEN)
    expect(filesWithTheToken).toBe('')
  })
})
