import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { Client, Tool } from '@modelcontextprotocol/client'
import { createMigratedDatabase } from '@workcell/postgres/testing'
import { TOOL_ERROR_CODES } from '#/host/failure-codes.ts'
import { mcpServerCard } from '#/mcp-server/server-card.ts'
import { toolResultText } from '#/testing/tool-result-text.ts'
import { REPOSITORY } from '#/workers/__tests__/worker-fixtures.ts'
import {
  openWorkers,
  openWorkerTestbed
} from '#/workers/__tests__/worker-testbed.ts'
import {
  COLLEAGUE_TOKEN,
  connectMcpClient,
  STARTER_TOKEN
} from './mcp-client.ts'
import {
  CASES,
  consoleStub,
  ORCHESTRATOR_REPLY,
  type BoardStub,
  type CaseParams
} from './mcp-surface-cases.ts'

type Rule =
  | 'title'
  | 'description'
  | 'shortDescription'
  | 'annotations'
  | 'strictInput'
  | 'flatInput'
  | 'noThreadId'
  | 'describedArguments'
  | 'outputSchema'

type Mode = {
  caller: string
  token: typeof STARTER_TOKEN
  search: string
  listed: readonly string[]
}

const MAX_TOOLS = 25

const MAX_LIST_TOKENS = 6000

const CHARS_PER_TOKEN = 4

const MAX_DESCRIPTION = 250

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

const SCRIPT = [
  { text: ORCHESTRATOR_REPLY },
  { text: 'I read it. Shall I open a pull request?' },
  { text: 'Opening it.' },
  { text: 'Adding the tests.' }
]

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
    'shortDescription',
    ({ description = '' }) => {
      return description.length <= MAX_DESCRIPTION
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
    'flatInput',
    ({ inputSchema }) => {
      return !['anyOf', 'oneOf', 'allOf'].some((key) => {
        return key in inputSchema
      })
    }
  ],
  [
    'noThreadId',
    ({ inputSchema }) => {
      return inputSchema.properties?.threadId === undefined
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

const TANSTACK_BUILT_INS = new Map<string, readonly Rule[]>([
  ['ask_orchestrator', ['outputSchema']],
  ['answer_orchestrator', ['outputSchema']],
  ['get_orchestrator_status', ['outputSchema']],
  ['stop_orchestrator', ['outputSchema']]
])

const EVERY_TOOL = [
  'ask_orchestrator',
  'answer_orchestrator',
  'get_orchestrator_status',
  'stop_orchestrator',
  'list_workers',
  'start_worker',
  'message_worker',
  'answer_worker',
  'stop_worker',
  'get_board',
  'get_worker'
]

const STARTER_MODE: Mode = {
  caller: 'an allowed starter',
  token: STARTER_TOKEN,
  search: '',
  listed: EVERY_TOOL
}

const MODES: readonly Mode[] = [
  STARTER_MODE,
  {
    caller: 'a colleague',
    token: COLLEAGUE_TOKEN,
    search: '',
    listed: [
      'ask_orchestrator',
      'answer_orchestrator',
      'get_orchestrator_status',
      'stop_orchestrator',
      'list_workers',
      'get_board',
      'get_worker'
    ]
  },
  {
    caller: 'an allowed starter who reads only',
    token: STARTER_TOKEN,
    search: '?read_only=true',
    listed: [
      'get_orchestrator_status',
      'list_workers',
      'get_board',
      'get_worker'
    ]
  },
  {
    caller: 'an allowed starter on the orchestrator toolset',
    token: STARTER_TOKEN,
    search: '?toolsets=orchestrator',
    listed: [
      'ask_orchestrator',
      'answer_orchestrator',
      'get_orchestrator_status',
      'stop_orchestrator'
    ]
  },
  {
    caller: 'an allowed starter on the workers toolset',
    token: STARTER_TOKEN,
    search: '?toolsets=workers',
    listed: [
      'list_workers',
      'start_worker',
      'message_worker',
      'answer_worker',
      'stop_worker'
    ]
  },
  {
    caller: 'a colleague who reads the console only',
    token: COLLEAGUE_TOKEN,
    search: '?toolsets=console&read_only=true',
    listed: ['get_board', 'get_worker']
  },
  {
    caller: 'a caller who names no toolset the server knows',
    token: STARTER_TOKEN,
    search: '?toolsets=deploys',
    listed: []
  }
]

function namesOf(tools: readonly Tool[]) {
  return tools.map(({ name }) => {
    return name
  })
}

function brokenRulesOf(tool: Tool) {
  return [...RULES].flatMap(([rule, holds]) => {
    return holds(tool) ? [] : [rule]
  })
}

function unexceptedRulesOf(tools: Tool[]) {
  return tools.flatMap((tool) => {
    const excepted = TANSTACK_BUILT_INS.get(tool.name) ?? []

    return brokenRulesOf(tool)
      .filter((rule) => {
        return !excepted.includes(rule)
      })
      .map((rule) => {
        return `${tool.name} breaks ${rule}`
      })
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

function readOnlyMismatches(every: Tool[], readOnly: Tool[]) {
  const readOnlyNames = namesOf(readOnly)

  return every.flatMap(({ name, annotations }) => {
    return (annotations?.readOnlyHint === true) === readOnlyNames.includes(name)
      ? []
      : [name]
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

function toolNamesIn(instructions: string) {
  return [...CASES.keys()].filter((name) => {
    return new RegExp(`\\b${name}\\b`, 'u').test(instructions)
  })
}

function inCaseOrder(listed: readonly string[]) {
  const order = [...CASES.keys()]

  return listed.toSorted((left, right) => {
    return order.indexOf(left) - order.indexOf(right)
  })
}

function runInOrder(listed: readonly string[], params: CaseParams) {
  return inCaseOrder(listed).reduce<Promise<[string, boolean][]>>(
    async (done, name) => {
      const outcomes = await done
      const run = CASES.get(name)
      const works = run === undefined ? false : await run(params)

      return [...outcomes, [name, works]]
    },
    Promise.resolve([])
  )
}

function worksForEach(listed: readonly string[]) {
  return inCaseOrder(listed).map((name) => {
    return [name, true]
  })
}

function hiddenNamedIn(tools: Tool[]) {
  const listed = namesOf(tools)

  return tools.flatMap(({ name, description = '' }) => {
    return toolNamesIn(description)
      .filter((named) => {
        return !listed.includes(named)
      })
      .map((named) => {
        return `${name} names ${named}`
      })
  })
}

async function refusalOf(client: Client, tool: Tool) {
  const result = await client.callTool({
    name: tool.name,
    arguments: probeArgumentsOf(tool)
  })

  return result.isError === true ? [toolResultText(result)] : []
}

async function acceptedUnknownArgumentOf(client: Client, tool: Tool) {
  const result = await client.callTool({
    name: tool.name,
    arguments: { ...probeArgumentsOf(tool), threadId: 'mcp/someone' }
  })
  const text = toolResultText(result)

  return result.isError === true && !CODED_REFUSAL.test(text)
    ? []
    : [`${tool.name}: ${text}`]
}

function isUncoded(refusal: string) {
  return !CODED_REFUSAL.test(refusal)
}

async function openSurface(responses: typeof SCRIPT = []) {
  const board: BoardStub = { reads: 0 }
  const url = await createMigratedDatabase()
  const agent = await openWorkers(url, responses)

  return {
    agent,
    board,
    connect: (mode: Pick<Mode, 'token' | 'search'>) => {
      return connectMcpClient(agent, mode.token, {
        search: mode.search,
        consoleApp: consoleStub(board)
      })
    }
  }
}

describe('the MCP surface of the host', () => {
  beforeAll(() => {
    return openWorkerTestbed()
  })

  it('names a case for every tool it can list, so a new tool fails here until a test calls it', async () => {
    const surface = await openSurface()
    await using agent = surface.agent
    await using client = await surface.connect(STARTER_MODE)

    const { tools } = await client.listTools()

    expect([...CASES.keys()].toSorted()).toStrictEqual(
      namesOf(tools).toSorted()
    )
  })

  it.each(MODES)(
    'lists to $caller only the tools they can call, names no other tool in its instructions or descriptions, and runs each one end to end',
    async (mode) => {
      const surface = await openSurface(SCRIPT)
      await using agent = surface.agent
      await using client = await surface.connect(mode)

      const { tools } = await client.listTools()
      const listed = namesOf(tools)
      const instructions = z.string().parse(client.getInstructions())
      const outcomes = await runInOrder(listed, {
        agent,
        client,
        board: surface.board
      })

      expect(listed.toSorted()).toStrictEqual(mode.listed.toSorted())
      expect(toolNamesIn(instructions).toSorted()).toStrictEqual(
        listed.toSorted()
      )
      expect(hiddenNamedIn(tools)).toStrictEqual([])
      expect(outcomes).toStrictEqual(worksForEach(listed))
    }
  )

  it('refuses a tool it does not list for the caller, and runs nothing', async () => {
    const surface = await openSurface()
    await using agent = surface.agent
    await using client = await surface.connect({
      token: STARTER_TOKEN,
      search: '?read_only=true'
    })

    const start = client.callTool({
      name: 'start_worker',
      arguments: { repository: REPOSITORY, task: 'Fix it.', subject: 'fix' }
    })
    const ask = client.callTool({
      name: 'ask_orchestrator',
      arguments: { message: 'Hi.' }
    })

    await expect(start).rejects.toThrow('Tool start_worker not found')
    await expect(ask).rejects.toThrow('Tool ask_orchestrator not found')
    await expect(agent.workers.listWorkers()).resolves.toStrictEqual([])
    expect(agent.model.state.callCount).toBe(0)
  })

  it('refuses an argument it does not know on every tool, before any backend call', async () => {
    const surface = await openSurface()
    await using agent = surface.agent
    await using client = await surface.connect(STARTER_MODE)
    const { tools } = await client.listTools()

    const accepted = await Promise.all(
      tools.map((tool) => {
        return acceptedUnknownArgumentOf(client, tool)
      })
    )

    expect(accepted.flat()).toStrictEqual([])
    expect(agent.model.state.callCount).toBe(0)
    expect(surface.board.reads).toBe(0)
    await expect(agent.workers.listWorkers()).resolves.toStrictEqual([])
  })

  it('holds every tool it lists to the rules of a good server and to its budget, past the exceptions it names', async () => {
    const surface = await openSurface()
    await using agent = surface.agent
    await using client = await surface.connect(STARTER_MODE)

    await using readOnlyClient = await surface.connect({
      token: STARTER_TOKEN,
      search: '?read_only=true'
    })

    const { tools } = await client.listTools()
    const readOnly = await readOnlyClient.listTools()
    const listTokens = JSON.stringify({ tools }).length / CHARS_PER_TOKEN

    expect(unexceptedRulesOf(tools)).toStrictEqual([])
    expect(unneededExceptionsAmong(tools)).toStrictEqual([])
    expect(readOnlyMismatches(tools, readOnly.tools)).toStrictEqual([])
    expect(tools.length).toBeLessThanOrEqual(MAX_TOOLS)
    expect(listTokens).toBeLessThanOrEqual(MAX_LIST_TOKENS)
  })

  it('opens each refusal of a worker tool with a code of the closed list, for a starter with no live worker', async () => {
    const surface = await openSurface()
    await using agent = surface.agent
    await using client = await surface.connect({
      token: STARTER_TOKEN,
      search: '?toolsets=workers'
    })
    const { tools } = await client.listTools()

    const refusalsByTool = await Promise.all(
      tools.map((tool) => {
        return refusalOf(client, tool)
      })
    )
    const refusals = refusalsByTool.flat()

    expect(refusals.length).toBeGreaterThan(0)
    expect(refusals.filter(isUncoded)).toStrictEqual([])
  })

  it('matches the record of its surface, so a change of a tool, of the instructions or of the server card shows in the pull request that makes it', async () => {
    const url = await createMigratedDatabase()
    await using agent = await openWorkers(url, [])
    await using client = await connectMcpClient(agent, STARTER_TOKEN)
    const { tools } = await client.listTools()

    const surface = {
      instructions: client.getInstructions(),
      serverCard: mcpServerCard(SERVER_URL),
      tools
    }

    await expect(`${JSON.stringify(surface, null, 2)}\n`).toMatchFileSnapshot(
      './mcp-surface.json'
    )
  })
})
