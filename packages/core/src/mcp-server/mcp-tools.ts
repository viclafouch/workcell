import type { HarnessMcpCaller } from '@tanstack/ai-mcp/harness'
import type { IsStarter } from '#/host/allowed-senders.ts'
import {
  LIST_WORKERS,
  WORKER_TOOL_NAMES
} from '#/orchestrator/worker-tool-names.ts'
import { CONSOLE_TOOL_NAMES } from './console-tool-names.ts'

export const ORCHESTRATOR_TOOL_NAMES = {
  chat: 'ask_orchestrator',
  resolve: 'answer_orchestrator',
  status: 'get_orchestrator_status',
  cancel: 'stop_orchestrator'
} as const

const TOOLSETS = ['orchestrator', 'workers', 'console'] as const

type McpToolset = (typeof TOOLSETS)[number]

type McpToolEntry = {
  name: string
  toolset: McpToolset
  isReadOnly: boolean
  isStarterOnly: boolean
}

const MCP_TOOLS: readonly McpToolEntry[] = [
  {
    name: ORCHESTRATOR_TOOL_NAMES.chat,
    toolset: 'orchestrator',
    isReadOnly: false,
    isStarterOnly: false
  },
  {
    name: ORCHESTRATOR_TOOL_NAMES.resolve,
    toolset: 'orchestrator',
    isReadOnly: false,
    isStarterOnly: false
  },
  {
    name: ORCHESTRATOR_TOOL_NAMES.status,
    toolset: 'orchestrator',
    isReadOnly: true,
    isStarterOnly: false
  },
  {
    name: ORCHESTRATOR_TOOL_NAMES.cancel,
    toolset: 'orchestrator',
    isReadOnly: false,
    isStarterOnly: false
  },
  ...WORKER_TOOL_NAMES.map((name) => {
    const isRead = name === LIST_WORKERS

    return {
      name,
      toolset: 'workers' as const,
      isReadOnly: isRead,
      isStarterOnly: !isRead
    }
  }),
  {
    name: CONSOLE_TOOL_NAMES.board,
    toolset: 'console',
    isReadOnly: true,
    isStarterOnly: false
  },
  {
    name: CONSOLE_TOOL_NAMES.worker,
    toolset: 'console',
    isReadOnly: true,
    isStarterOnly: false
  }
]

export const STARTER_ONLY_TOOLS = MCP_TOOLS.flatMap(
  ({ name, isStarterOnly }) => {
    return isStarterOnly ? [name] : []
  }
)

type ListedMcpToolsParams = { isStarter: IsStarter; hasConsole: boolean }

function toolsetsOf(params: URLSearchParams | undefined) {
  const asked = params?.get('toolsets')

  return asked === null || asked === undefined
    ? TOOLSETS
    : asked.split(',').map((toolset) => {
        return toolset.trim()
      })
}

export function listedMcpTools(
  { isStarter, hasConsole }: ListedMcpToolsParams,
  { user, request }: HarnessMcpCaller
) {
  const params =
    request === undefined ? undefined : new URL(request.url).searchParams
  const isReadOnlyAsked = params?.get('read_only') === 'true'
  const toolsets: readonly string[] = toolsetsOf(params)
  const isCallerStarter = isStarter(user)

  return MCP_TOOLS.filter((tool) => {
    return (
      (hasConsole || tool.toolset !== 'console') &&
      toolsets.includes(tool.toolset) &&
      (!isReadOnlyAsked || tool.isReadOnly) &&
      (isCallerStarter || !tool.isStarterOnly)
    )
  }).map(({ name }) => {
    return name
  })
}
