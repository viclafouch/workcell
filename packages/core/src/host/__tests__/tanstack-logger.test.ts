import { describe, expect, it } from 'vitest'
import {
  Client,
  StreamableHTTPClientTransport
} from '@modelcontextprotocol/client'
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import { toSdkLogger } from '#/host/tanstack-logger.ts'
import { SILENT_HOST_LOGGER } from '#/testing/test-doubles.ts'

const TOOLLESS_URL = new URL('https://mcp.toolless.test/mcp')

const toollessServer = createMcpHandler(() => {
  return new McpServer({ name: 'toolless', version: '1.0.0' })
})

describe('toSdkLogger', () => {
  it('writes the diagnostics of an MCP SDK client to the host log, never to the console', async () => {
    const debugLines: { details: object; message: string }[] = []
    const client = new Client(
      { name: 'workcell', version: '1.0.0' },
      {
        logger: toSdkLogger({
          ...SILENT_HOST_LOGGER,
          debug: (details, message) => {
            debugLines.push({ details, message })
          }
        })
      }
    )
    await client.connect(
      new StreamableHTTPClientTransport(TOOLLESS_URL, {
        fetch: async (url, init) => {
          return toollessServer.fetch(new Request(url, init))
        }
      })
    )

    await client.listTools()
    await client.close()

    expect(debugLines).toHaveLength(1)
    expect(debugLines[0]?.message).toContain(
      'server does not advertise tools capability'
    )
  })
})
