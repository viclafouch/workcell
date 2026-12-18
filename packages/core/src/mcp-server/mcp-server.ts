import type { AnyHarness, HarnessHost, HarnessUser } from '@tanstack/ai-harness'
import {
  createHarnessMcpServer,
  type HarnessMcpCaller,
  type HarnessMcpServerOptions
} from '@tanstack/ai-mcp/harness'
import { mcpThreadOf, type IsStarter } from '#/host/allowed-senders.ts'
import { StartRefusalError } from '#/host/start-refusal.ts'
import {
  MCP_ORCHESTRATOR_TOOLS,
  mcpInstructions
} from '#/prompts/mcp-server.ts'
import type { ViewWorkers } from '#/workers/view/worker-view-reader.ts'
import { listedMcpTools } from './mcp-tools.ts'
import { MCP_SERVER_IDENTITY } from './server-card.ts'
import { workerTasks } from './worker-tasks.ts'

export type McpServerOptions = {
  tokens: Readonly<Record<string, string>>
}

export class McpTokenMissingError extends StartRefusalError {
  constructor(secretName: string) {
    super(
      `The MCP server of the host names the token ${secretName}, and the host holds no secret of that name. Store it in the secret store of the host, then start again.`,
      { secretName }
    )
    this.name = 'McpTokenMissingError'
  }
}

export function mcpPeople(
  { tokens }: McpServerOptions,
  secrets: Readonly<Record<string, string>>
) {
  const people = new Map(
    Object.entries(tokens).map(([secretName, personId]) => {
      const token = secrets[secretName]

      if (token === undefined) {
        throw new McpTokenMissingError(secretName)
      }

      return [token, { id: personId }]
    })
  )

  return (token: string): HarnessUser | undefined => {
    return people.get(token)
  }
}

export type OpenMcpServerOptions = {
  consoleApp?: HarnessMcpServerOptions['setup']
}

type McpServerSources = {
  mcp: McpServerOptions | undefined
  orchestrator: { harness: AnyHarness } | undefined
  host: HarnessHost
  isStarter: IsStarter
  workers: Parameters<typeof workerTasks>[0]['workers']
  viewWorkers: ViewWorkers
}

type OpenMcpServerParams = McpServerSources & OpenMcpServerOptions

async function openMcpServer({
  mcp,
  orchestrator,
  host,
  isStarter,
  workers,
  viewWorkers,
  consoleApp
}: OpenMcpServerParams) {
  if (mcp === undefined || orchestrator === undefined) {
    return
  }

  const listedFor = (caller: HarnessMcpCaller) => {
    return listedMcpTools(
      { isStarter, hasConsole: consoleApp !== undefined },
      caller
    )
  }

  return createHarnessMcpServer({
    host,
    harness: orchestrator.harness,
    name: MCP_SERVER_IDENTITY.name,
    version: MCP_SERVER_IDENTITY.version,
    tools: MCP_ORCHESTRATOR_TOOLS,
    prefixNames: false,
    setup: consoleApp,
    scope: (caller) => {
      const listed = listedFor(caller)

      return {
        tools: (name) => {
          return listed.includes(name)
        },
        instructions: mcpInstructions({
          listed,
          isStarter: isStarter(caller.user)
        })
      }
    },
    extensions: [
      workerTasks({
        workers,
        viewWorkers,
        personOf: async (request) => {
          return (await host.getUserOfRequest({ request })) ?? null
        },
        lists: (caller, tool) => {
          return listedFor(caller).includes(tool)
        }
      })
    ],
    threadId: (user) => {
      if (user === undefined) {
        throw new Error('The MCP server of the host serves people only.')
      }

      return mcpThreadOf(user)
    }
  })
}

export function mcpServerOpener(sources: McpServerSources) {
  return (options: OpenMcpServerOptions = {}) => {
    return openMcpServer({ ...sources, ...options })
  }
}
