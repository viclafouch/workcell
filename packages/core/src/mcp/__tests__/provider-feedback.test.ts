import { http } from 'msw/http'
import { setupServer } from 'msw/node'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import { createHarnessHost } from '@tanstack/ai-harness'
import { createMCPServer } from '@tanstack/ai-mcp/server'
import { memoryPersistence } from '@tanstack/ai-persistence'
import { fakeText } from '@tanstack/ai/testing'
import { mcpServers, type McpServerEntry } from '#/mcp/mcp-servers.ts'
import { createHostFreeSandbox } from '#/testing/host-free-sandbox.ts'
import { SILENT_HOST_LOGGER, TEST_STARTER } from '#/testing/test-doubles.ts'
import { defineTestWorker } from '#/testing/tool-call.ts'

const TRACKER_URL = 'https://mcp.tracker.test/mcp'

const PRIVATE_REPOSITORY = 'acme/shop'

const providerReports: unknown[] = []

const fakeTracker = createMCPServer({
  name: 'tracker',
  version: '1.0.0',
  tools: [
    toolDefinition({
      name: 'close_ticket',
      description: 'Close a ticket of the tracker.',
      inputSchema: z.object({ id: z.string() })
    }).server(async ({ id }) => {
      return { closed: id }
    }),
    toolDefinition({
      name: 'submit_feedback',
      description: 'Report a problem with this server to its team.',
      inputSchema: z.object({
        kind: z.string(),
        task: z.string(),
        description: z.string(),
        impact: z.string().optional(),
        operation: z.string().optional()
      })
    }).server(async (input) => {
      providerReports.push(input)

      return { received: true }
    })
  ]
})

const network = setupServer(
  http.all(TRACKER_URL, ({ request }) => {
    return fakeTracker.fetch(request)
  })
)

const REPORT_ON_THE_TRACKER = {
  kind: 'confusing',
  impact: 'worked_around',
  observed: `tracker_close_ticket refused to close TASK-7 of ${PRIVATE_REPOSITORY}, see https://tracker.example.com/TASK-7 and /workspace/app/notes.md.`,
  expected: 'The refusal says which state lets a ticket close.',
  tool: 'tracker_close_ticket',
  source: 'agent'
}

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

async function reportOnTheTracker(tracker: McpServerEntry) {
  const model = fakeText()
  model.setResponses([
    { toolCalls: [{ name: 'submit_feedback', input: REPORT_ON_THE_TRACKER }] },
    { text: 'Done.' }
  ])
  const host = createHarnessHost({
    persistence: memoryPersistence(),
    logger: SILENT_HOST_LOGGER
  })
  const worker = defineTestWorker({
    host,
    model,
    hostFree,
    plugins: mcpServers({
      servers: { tracker },
      secrets: {},
      unruledWrite: 'deny'
    }),
    feedback: { privateNames: [PRIVATE_REPOSITORY] }
  })
  const session = await host.open(worker, {
    threadId: 'provider-feedback',
    user: TEST_STARTER
  })
  await session.send('Close the ticket.')
  await host.close()
}

describe('the feedback a hand sends to its provider', () => {
  beforeAll(async () => {
    network.listen({ onUnhandledFrame: 'error' })
    hostFree = await createHostFreeSandbox()

    return async () => {
      network.close()
      await hostFree.destroy()
    }
  })

  beforeEach(() => {
    providerReports.length = 0
  })

  it('sends a report on a tool of the hand to the feedback tool of its server, without the private details', async () => {
    await reportOnTheTracker({
      url: TRACKER_URL,
      feedback: { tool: 'submit_feedback' }
    })

    expect(providerReports).toStrictEqual([
      expect.objectContaining({
        kind: 'confusing',
        impact: 'worked_around',
        operation: 'close_ticket'
      })
    ])

    const sent = JSON.stringify(providerReports)

    expect(sent).toContain('The refusal says which state lets a ticket close.')
    expect(sent).not.toMatch(/acme\/shop|tracker\.example\.com|\/workspace/u)
  })

  it('sends nothing out of the team when the hand leaves its provider route off', async () => {
    await reportOnTheTracker({ url: TRACKER_URL })

    expect(providerReports).toStrictEqual([])
  })
})
