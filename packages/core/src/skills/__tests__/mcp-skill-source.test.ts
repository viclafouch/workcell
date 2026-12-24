import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { InMemoryTransport, type Transport } from '@modelcontextprotocol/client'
import { propagation, SpanKind, trace } from '@opentelemetry/api'
import { W3CTraceContextPropagator } from '@opentelemetry/core'
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider
} from '@opentelemetry/sdk-trace'
import type { LogLine } from '#/host/mcp-server-log.ts'
import {
  mcpSkillSource,
  type McpSkillServer
} from '#/skills/mcp-skill-source.ts'
import { createHostFreeSandbox } from '#/testing/host-free-sandbox.ts'
import { runWorkerToolCall, type ToolCall } from '#/testing/tool-call.ts'
import {
  REVIEW_BODY,
  serveSkillsOnHttp,
  SIGNATURES,
  skillFiles,
  STANDARDS,
  startSkillServer,
  testMcpServer
} from './skill-server.ts'
import {
  serveSkillsOnStdio,
  STDIO_SERVER_GREETING
} from './stdio-skill-server.ts'

const STDIO_SERVER = pathToFileURL(
  join(import.meta.dirname, 'stdio-skill-server.ts')
).href

const LOAD_REVIEW = { name: 'load_skill', input: { name: 'team:review' } }

const STEPS = '# Steps\n\nBranch, build, review.\n'

const WRITE_EMPTY_TODOS = { name: 'todo_write', input: { todos: [] } }

function serverWithoutSkills(): Transport {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  void testMcpServer().connect(serverSide)

  return clientSide
}

const SKILLS_LIST = 'skills/list'

const W3C_TRACEPARENT = /^00-[\da-f]{32}-[\da-f]{16}-0[01]$/u

const sentRequestSchema = z.object({
  method: z.string(),
  params: z
    .object({
      _meta: z.object({ traceparent: z.string().optional() }).optional()
    })
    .optional()
})

function traceparentsOf(messages: readonly unknown[], method: string) {
  return messages.flatMap((message) => {
    const request = sentRequestSchema.safeParse(message)

    return request.success && request.data.method === method
      ? [request.data.params?._meta?.traceparent]
      : []
  })
}

function recordingSends(connect: () => Transport) {
  const sent: unknown[] = []

  return {
    sent,
    connect: () => {
      const transport = connect()
      const send = transport.send.bind(transport)
      transport.send = async (message, options) => {
        sent.push(message)

        return send(message, options)
      }

      return transport
    }
  }
}

function recordingLog() {
  return {
    debug: vi.fn<LogLine>(),
    info: vi.fn<LogLine>(),
    warn: vi.fn<LogLine>(),
    error: vi.fn<LogLine>()
  }
}

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

function readResource(skill: string, path: string) {
  return { name: 'read_skill_resource', input: { skill, path } }
}

async function runWithTeamSkills(
  toolCall: ToolCall,
  server: McpSkillServer['server'],
  log = recordingLog()
) {
  await using source = mcpSkillSource({ prefix: 'team', server, log })

  return await runWorkerToolCall({
    hostFree,
    toolCall,
    skillSources: [source]
  })
}

describe('the skills of an MCP server', () => {
  beforeAll(async () => {
    hostFree = await createHostFreeSandbox()

    return async () => {
      await hostFree.destroy()
    }
  })

  it('reach the worker under the prefix of the distribution, with the body the server serves', async () => {
    const server = await startSkillServer()

    const run = await runWithTeamSkills(LOAD_REVIEW, server.connect)

    expect(run.systemPrompt).toContain('team:review')
    expect(run.systemPrompt).toContain('team:break')
    expect(JSON.parse(run.result)).toMatchObject({
      skill: 'team:review',
      content: REVIEW_BODY.trimEnd()
    })
  })

  it('name a skill under a namespace of the server after that namespace, as a coding agent names a skill of a plugin, and give its files', async () => {
    const server = await startSkillServer({
      files: {
        ...skillFiles(),
        'ops/start/SKILL.md':
          '---\nname: start\ndescription: Take a ticket to a pull request.\n---\n\n# Start\n',
        'ops/start/STEPS.md': STEPS
      }
    })

    const run = await runWithTeamSkills(
      { name: 'load_skill', input: { name: 'ops:start' } },
      server.connect
    )
    const resource = await runWithTeamSkills(
      readResource('ops:start', 'STEPS.md'),
      server.connect
    )

    expect(run.systemPrompt).toContain('team:review')
    expect(run.systemPrompt).toContain('ops:start')
    expect(run.systemPrompt).not.toContain('team:start')
    expect(JSON.parse(run.result)).toMatchObject({
      skill: 'ops:start',
      content: '# Start'
    })
    expect(JSON.parse(resource.result)).toMatchObject({
      skill: 'ops:start',
      path: 'STEPS.md',
      content: STEPS
    })
  })

  it('leave out two skills that get one name, and name both in the host log', async () => {
    const log = recordingLog()
    const server = await startSkillServer({
      files: {
        ...skillFiles(),
        'start/SKILL.md':
          '---\nname: start\ndescription: Start at the root.\n---\n\n# Root\n',
        'team/start/SKILL.md':
          '---\nname: start\ndescription: Start in the namespace.\n---\n\n# Namespace\n'
      }
    })

    const run = await runWithTeamSkills(LOAD_REVIEW, server.connect, log)

    expect(run.systemPrompt).toContain('team:review')
    expect(run.systemPrompt).not.toContain('team:start')
    expect(log.warn).toHaveBeenCalledWith(
      {
        name: 'team:start',
        uris: ['skill://start/SKILL.md', 'skill://team/start/SKILL.md']
      },
      'Two skills of the server get one name: the agents get neither.'
    )
  })

  it('show the worker the whole description of each skill, as a coding agent shows it', async () => {
    const server = await startSkillServer()

    const run = await runWithTeamSkills(LOAD_REVIEW, server.connect)

    expect(run.systemPrompt).toContain(
      'Review a diff in two fresh contexts. Use when a person asks for a review.'
    )
  })

  it('give the worker each file of a skill, checked against the manifest', async () => {
    const server = await startSkillServer()

    const run = await runWithTeamSkills(
      readResource('team:review', 'STANDARDS.md'),
      server.connect
    )

    expect(JSON.parse(run.result)).toMatchObject({
      skill: 'team:review',
      path: 'STANDARDS.md',
      content: STANDARDS
    })
  })

  it('read each file through the verifying client, which refuses bytes that no longer match the manifest', async () => {
    const server = await startSkillServer({
      served: {
        ...skillFiles(),
        'review/STANDARDS.md': '# Standards\n\nAnything goes.\n'
      }
    })

    const run = await runWithTeamSkills(
      readResource('team:review', 'STANDARDS.md'),
      server.connect
    )

    expect(run.result).not.toContain('Anything goes.')
    expect(JSON.parse(run.result)).toHaveProperty('error')
  })

  it('keep each read inside the files of the skill it reads through', async () => {
    const server = await startSkillServer()

    const run = await runWithTeamSkills(
      readResource('team:review', 'SIGNATURES.md'),
      server.connect
    )

    expect(run.result).not.toContain(SIGNATURES)
    expect(JSON.parse(run.result)).toHaveProperty('error')
  })

  it('leave out a skill with no manifest', async () => {
    const server = await startSkillServer({ dynamicSkills: ['break'] })

    const run = await runWithTeamSkills(LOAD_REVIEW, server.connect)

    expect(run.systemPrompt).toContain('team:review')
    expect(run.systemPrompt).not.toContain('team:break')
  })

  it('come back on a new connection after the server drops the last one', async () => {
    const server = await startSkillServer()
    await using source = mcpSkillSource({
      prefix: 'team',
      server: server.connect,
      log: recordingLog()
    })
    await runWorkerToolCall({
      hostFree,
      toolCall: LOAD_REVIEW,
      skillSources: [source]
    })

    await server.dropConnections()
    const run = await runWorkerToolCall({
      hostFree,
      toolCall: LOAD_REVIEW,
      skillSources: [source]
    })

    expect(run.systemPrompt).toContain('team:review')
    expect(JSON.parse(run.result)).toMatchObject({
      content: REVIEW_BODY.trimEnd()
    })
    expect(server.connectionCount()).toBe(1)
  })

  it('trace each request of the source, and send its trace context to the server', async () => {
    const exporter = new InMemorySpanExporter()
    trace.setGlobalTracerProvider(
      new TracerProvider({
        spanProcessors: [new SimpleSpanProcessor({ exporter })]
      })
    )
    propagation.setGlobalPropagator(new W3CTraceContextPropagator())

    try {
      const server = await startSkillServer()
      const sends = recordingSends(server.connect)
      await using source = mcpSkillSource({
        prefix: 'team',
        server: sends.connect,
        log: recordingLog()
      })
      await source.list()

      expect(
        exporter.getFinishedSpans().map(({ name, kind }) => {
          return { name, kind }
        })
      ).toContainEqual({ name: SKILLS_LIST, kind: SpanKind.CLIENT })

      const [traceparent] = traceparentsOf(sends.sent, SKILLS_LIST)

      expect(traceparent).toMatch(W3C_TRACEPARENT)
    } finally {
      propagation.disable()
      trace.disable()
    }
  })

  it('reach the worker from a server the host starts on stdio, with its stderr in the host log', async () => {
    const log = recordingLog()

    const run = await runWithTeamSkills(
      LOAD_REVIEW,
      {
        command: process.execPath,
        args: [
          '--input-type=module',
          '--eval',
          `const server = await import(${JSON.stringify(STDIO_SERVER)}); await server[${JSON.stringify(serveSkillsOnStdio.name)}]()`
        ]
      },
      log
    )

    expect(JSON.parse(run.result)).toMatchObject({
      skill: 'team:review',
      content: REVIEW_BODY.trimEnd()
    })
    await expect
      .poll(() => {
        return log.info.mock.calls
      })
      .toContainEqual([
        { stderr: STDIO_SERVER_GREETING },
        'The skills server wrote to stderr.'
      ])
  })

  it('reach the worker from a server at a URL', async () => {
    await using server = await serveSkillsOnHttp()

    const run = await runWithTeamSkills(LOAD_REVIEW, server.url)

    expect(JSON.parse(run.result)).toMatchObject({
      skill: 'team:review',
      content: REVIEW_BODY.trimEnd()
    })
  })

  it('let the worker run when the server is down, and say so', async () => {
    const log = recordingLog()

    const run = await runWithTeamSkills(
      WRITE_EMPTY_TODOS,
      () => {
        throw new Error('The skills server is down.')
      },
      log
    )

    expect(run.modelTools).toContain('bash')
    expect(run.systemPrompt).not.toContain('team:review')
    expect(log.warn).toHaveBeenCalledWith(
      { error: new Error('The skills server is down.'), prefix: 'team' },
      'The skills server is unavailable: the agents run without its skills.'
    )
  })

  it('say when the server does not serve the Skills extension', async () => {
    const log = recordingLog()
    const run = await runWithTeamSkills(
      WRITE_EMPTY_TODOS,
      serverWithoutSkills,
      log
    )

    expect(run.systemPrompt).not.toContain('team:')
    expect(log.warn).toHaveBeenCalledWith(
      {
        error: new Error(
          'The MCP server of the team skills does not serve the Skills extension.'
        ),
        prefix: 'team'
      },
      'The skills server is unavailable: the agents run without its skills.'
    )
  })
})

describe('the connection of a skills server', () => {
  it('come back on a new connection after a request fails on the open one', async () => {
    const server = await startSkillServer({ failedLists: 1 })
    await using source = mcpSkillSource({
      prefix: 'team',
      server: server.connect,
      log: recordingLog()
    })

    const failed = await source.list()
    const listed = await source.list()

    expect(failed).toStrictEqual([])
    expect(
      listed.map(({ name }) => {
        return name
      })
    ).toStrictEqual(['team:review', 'team:break'])
    expect(server.connectionCount()).toBe(2)
  })
})
