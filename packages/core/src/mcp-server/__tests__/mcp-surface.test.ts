import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { Client, Tool } from '@modelcontextprotocol/client'
import { mcpServerCard } from '#/mcp-server/server-card.ts'
import { TOOL_ERROR_CODES } from '#/orchestrator/tool-errors.ts'
import { createMigratedDatabase } from '#/testing/test-database.ts'
import {
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'
import {
  COLLEAGUE_TOKEN,
  connectMcpClient,
  STARTER_TOKEN,
  textOf
} from './mcp-client.ts'

type Rule =
  | 'title'
  | 'description'
  | 'annotations'
  | 'strictInput'
  | 'describedArguments'
  | 'outputSchema'

const PROBE_STRING = 'unknown'

const PROBE_VALUES = new Map<string | undefined, unknown>([
  ['number', 0],
  ['boolean', false],
  ['array', []],
  ['object', {}]
])

const typedSchema = z.object({ type: z.string() }).partial()

const describedSchema = z.object({ description: z.string().min(1) })

const SERVER_URL = new URL('http://127.0.0.1:4100/mcp')

const CODED_REFUSAL = new RegExp(`^(${TOOL_ERROR_CODES.join('|')}): `, 'u')

const RULES = new Map<Rule, (tool: Tool) => boolean>([
  [
    'title',
    ({ title }) => {
      return Boolean(title)
    }
  ],
  [
    'description',
    ({ description }) => {
      return Boolean(description)
    }
  ],
  [
    'annotations',
    ({ annotations }) => {
      return (
        typeof annotations?.readOnlyHint === 'boolean' &&
        typeof annotations.idempotentHint === 'boolean' &&
        typeof annotations.openWorldHint === 'boolean' &&
        (annotations.readOnlyHint ||
          typeof annotations.destructiveHint === 'boolean')
      )
    }
  ],
  [
    'strictInput',
    ({ inputSchema }) => {
      return inputSchema.additionalProperties === false
    }
  ],
  [
    'describedArguments',
    ({ inputSchema }) => {
      return Object.values(inputSchema.properties ?? {}).every((property) => {
        return describedSchema.safeParse(property).success
      })
    }
  ],
  [
    'outputSchema',
    ({ outputSchema }) => {
      return outputSchema !== undefined
    }
  ]
])

const TANSTACK_BUILT_IN_GAPS: Rule[] = ['title', 'strictInput', 'outputSchema']

const TANSTACK_BUILT_INS = new Map<string, readonly Rule[]>([
  ['chat', TANSTACK_BUILT_IN_GAPS],
  ['steer', TANSTACK_BUILT_IN_GAPS],
  ['cancel', TANSTACK_BUILT_IN_GAPS],
  ['approve', TANSTACK_BUILT_IN_GAPS],
  ['reject', TANSTACK_BUILT_IN_GAPS],
  ['resolve', [...TANSTACK_BUILT_IN_GAPS, 'describedArguments']],
  ['answer', TANSTACK_BUILT_IN_GAPS],
  ['status', TANSTACK_BUILT_IN_GAPS]
])

function isExcepted(tool: Tool, rule: Rule) {
  return TANSTACK_BUILT_INS.get(tool.name)?.includes(rule) === true
}

function brokenRulesOf(tool: Tool) {
  return [...RULES].flatMap(([rule, holds]) => {
    return holds(tool) ? [] : [rule]
  })
}

function unneededExceptionsAmong(tools: Tool[]) {
  return [...TANSTACK_BUILT_INS].flatMap(([name, rules]) => {
    const tool = tools.find((candidate) => {
      return candidate.name === name
    })
    const broken = tool === undefined ? [] : brokenRulesOf(tool)

    return rules
      .filter((rule) => {
        return !broken.includes(rule)
      })
      .map((rule) => {
        return `${name} needs no exception to ${rule}`
      })
  })
}

function probeArgumentsOf({ inputSchema }: Tool) {
  return Object.fromEntries(
    (inputSchema.required ?? []).map((name) => {
      const { type } = typedSchema.parse(inputSchema.properties?.[name] ?? {})

      return [name, PROBE_VALUES.get(type) ?? PROBE_STRING]
    })
  )
}

async function refusalOf(client: Client, tool: Tool) {
  const result = await client.callTool({
    name: tool.name,
    arguments: probeArgumentsOf(tool)
  })

  return result.isError === true ? [textOf(result)] : []
}

function isUncoded(refusal: string) {
  return !CODED_REFUSAL.test(refusal)
}

async function readSurface() {
  const url = await createMigratedDatabase()
  await using agent = await openWorkers(url, [])
  await using client = await connectMcpClient(agent, STARTER_TOKEN)
  const { tools } = await client.listTools()

  return { instructions: client.getInstructions(), tools }
}

describe('the MCP surface of the host', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('holds every tool it lists to the rules of a good server, past the exceptions it names', async () => {
    const { tools } = await readSurface()

    const broken = tools.flatMap((tool) => {
      return brokenRulesOf(tool)
        .filter((rule) => {
          return !isExcepted(tool, rule)
        })
        .map((rule) => {
          return `${tool.name} breaks ${rule}`
        })
    })

    expect(broken).toStrictEqual([])
  })

  it('names no exception that a listed tool does not need', async () => {
    const { tools } = await readSurface()

    const unneeded = unneededExceptionsAmong(tools)

    expect(unneeded).toStrictEqual([])
  })

  it('opens each refusal of its tools with a code of the closed list, for a colleague and for a starter with no live worker', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [])
    await using starter = await connectMcpClient(agent, STARTER_TOKEN)
    await using colleague = await connectMcpClient(agent, COLLEAGUE_TOKEN)
    const { tools } = await starter.listTools()
    const probed = tools.filter((tool) => {
      return !TANSTACK_BUILT_INS.has(tool.name)
    })

    const refusalsByCall = await Promise.all(
      probed.flatMap((tool) => {
        return [starter, colleague].map((client) => {
          return refusalOf(client, tool)
        })
      })
    )
    const refusals = refusalsByCall.flat()

    expect(refusals.length).toBeGreaterThan(0)
    expect(refusals.filter(isUncoded)).toStrictEqual([])
  })

  it('matches the record of its surface, so a change of a tool, of the instructions or of the server card shows in the pull request that makes it', async () => {
    const { instructions, tools } = await readSurface()

    const surface = {
      instructions,
      serverCard: mcpServerCard(SERVER_URL),
      tools
    }

    await expect(`${JSON.stringify(surface, null, 2)}\n`).toMatchFileSnapshot(
      './mcp-surface.json'
    )
  })
})
