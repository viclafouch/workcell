import { mkdtempDisposable } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { defineSandbox } from '@tanstack/ai-sandbox'
import { fakeText } from '@tanstack/ai/testing'
import { createModelPricing, openWorkcell } from '@workcell/core'
import {
  createHostFreeSandbox,
  SILENT_HOST_LOGGER,
  TEST_STARTER
} from '@workcell/core/testing'
import {
  createMigratedDatabase,
  openTestDatabase
} from '@workcell/postgres/testing'
import { execFileAsync } from '#/exec-file.ts'
import { createLogger } from '#/logger.ts'
import { openHttpLayer, type HttpRoute } from '#/service/http-layer.ts'
import { mcpRoute } from '#/service/mcp-route.ts'

const SPEC_VERSION = '2026-07-28'

const SUITE = fileURLToPath(
  import.meta.resolve('@modelcontextprotocol/conformance/dist/index.js')
)

const BASELINE = fileURLToPath(
  new URL('mcp-conformance-baseline.yml', import.meta.url)
)

const TOKEN_SECRET_NAME = 'MCP_CONFORMANCE_TOKEN'

const TOKEN = 'mcp-conformance-token-value'

const failedSuiteSchema = z.object({
  stdout: z.string(),
  stderr: z.string()
})

const silentWorkcellLogger = {
  child: () => {
    return SILENT_HOST_LOGGER
  }
}

async function openConformanceWorkcell() {
  await using stack = new AsyncDisposableStack()
  const hostFree = await createHostFreeSandbox()
  stack.defer(hostFree.destroy)
  const database = openTestDatabase(await createMigratedDatabase())
  stack.defer(async () => {
    await database.close()
  })
  const model = fakeText()
  const workcell = await openWorkcell({
    store: { database, migrateCommand: 'pnpm db:migrate' },
    logger: silentWorkcellLogger,
    models: {
      worker: model,
      compaction: model,
      pricing: createModelPricing({ [model.model]: { input: 0, output: 0 } })
    },
    secrets: { [TOKEN_SECRET_NAME]: TOKEN },
    sandboxes: {
      provider: {
        destroy: hostFree.provider.destroy,
        list: hostFree.list
      },
      repositories: {}
    },
    senders: {
      starterIds: [TEST_STARTER.id],
      isColleagueThread: () => {
        return false
      }
    },
    orchestrator: {
      model,
      library: {
        sandbox: defineSandbox({
          id: 'conformance-library',
          provider: hostFree.provider
        }),
        repositories: {},
        pullIntervalMs: 60_000
      },
      name: 'Orchestrator',
      limits: { maxCostUsd: 1 },
      plugins: []
    },
    workers: {
      names: ['Alpha'],
      gitIdentity: {
        name: 'Host Developer',
        email: 'host@example.com',
        coAuthorEmail: 'noreply@example.com'
      },
      capacity: 1,
      maxRunningTurns: 1,
      limits: { maxCostUsd: 1 },
      skills: { dirs: [] },
      plugins: []
    },
    mcp: { tokens: { [TOKEN_SECRET_NAME]: TEST_STARTER.id } }
  })
  stack.use(workcell)
  const mcpServer = await workcell.openMcpServer()

  if (mcpServer === undefined) {
    throw new Error('The Workcell under test serves no MCP server.')
  }

  const opened = stack.move()

  return {
    mcpServer,
    [Symbol.asyncDispose]: async () => {
      await opened.disposeAsync()
    }
  }
}

function withTestToken(route: HttpRoute): HttpRoute {
  return {
    ...route,
    fetch: (request) => {
      const headers = new Headers(request.headers)
      headers.set('authorization', `Bearer ${TOKEN}`)

      return route.fetch(
        new Request(request.url, {
          method: request.method,
          headers,
          body: request.body,
          duplex: 'half'
        })
      )
    }
  }
}

async function suiteFailureReport(url: URL) {
  await using outputDir = await mkdtempDisposable(
    join(tmpdir(), 'mcp-conformance-')
  )

  try {
    await execFileAsync(process.execPath, [
      SUITE,
      'server',
      '--url',
      url.href,
      '--spec-version',
      SPEC_VERSION,
      '--suite',
      'all',
      '--expected-failures',
      BASELINE,
      '--output-dir',
      outputDir.path
    ])

    return ''
  } catch (error) {
    const { stdout, stderr } = failedSuiteSchema.parse(error)

    return `${stdout}\n${stderr}`
  }
}

describe('the MCP route of the host', () => {
  it(`passes the official MCP conformance suite on spec ${SPEC_VERSION}, past its baseline`, async () => {
    await using workcell = await openConformanceWorkcell()
    await using layer = await openHttpLayer({
      logger: createLogger({ level: 'silent' }),
      operator: {
        port: 0,
        routes: [withTestToken(mcpRoute({ mcpServer: workcell.mcpServer }))]
      }
    })

    expect(await suiteFailureReport(new URL('/mcp', layer.operatorUrl))).toBe(
      ''
    )
  })
})
