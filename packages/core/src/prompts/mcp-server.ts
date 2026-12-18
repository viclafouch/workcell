import type { HarnessMcpServerOptions } from '@tanstack/ai-mcp/harness'
import { TOOL_ERROR_CODES } from '#/host/failure-codes.ts'
import { CONSOLE_TOOL_NAMES } from '#/mcp-server/console-tool-names.ts'
import {
  ORCHESTRATOR_TOOL_NAMES,
  STARTER_ONLY_TOOLS
} from '#/mcp-server/mcp-tools.ts'
import {
  ANSWER_WORKER,
  LIST_WORKERS,
  MESSAGE_WORKER,
  START_WORKER,
  STOP_WORKER
} from '#/orchestrator/worker-tool-names.ts'

export const MCP_ORCHESTRATOR_TOOLS = {
  chat: {
    name: ORCHESTRATOR_TOOL_NAMES.chat,
    title: 'Ask the orchestrator',
    description:
      'Ask the orchestrator of the project about its code or its work, and wait for its answer. A message sent while it answers waits its turn. It writes to the orchestrator only, never to a worker.'
  },
  resolve: {
    name: ORCHESTRATOR_TOOL_NAMES.resolve,
    title: 'Answer the orchestrator',
    annotations: { destructiveHint: true },
    description:
      'Answer what the orchestrator waits on, one decision per wait by its waitId: approved for an approval, payload for any other kind. It answers the orchestrator only, never a worker.'
  },
  status: {
    name: ORCHESTRATOR_TOOL_NAMES.status,
    title: 'Show what the orchestrator does',
    description:
      'Show what the orchestrator does now in your conversation: its status, its open waits and its queued messages. It shows the orchestrator only, not the workers.'
  },
  cancel: {
    name: ORCHESTRATOR_TOOL_NAMES.cancel,
    title: 'Stop the orchestrator',
    description:
      'Stop the running answer of the orchestrator in your conversation. The conversation stays, and a new message starts it again. It stops the orchestrator only, never a worker.',
    annotations: { destructiveHint: false }
  },
  steer: false,
  approve: false,
  reject: false,
  answer: false
} satisfies HarnessMcpServerOptions['tools']

const INTRO =
  'This server drives the coding agents of a project: an orchestrator that answers on its code and its work, and workers that each take one task to a merged pull request in a sandbox of their own.'

const TOOL_LINES = new Map<string, string>([
  [
    ORCHESTRATOR_TOOL_NAMES.chat,
    'ask_orchestrator asks the orchestrator about the code or the work, in a conversation of your own.'
  ],
  [
    ORCHESTRATOR_TOOL_NAMES.resolve,
    'answer_orchestrator answers what the orchestrator waits on, by the waitId its answer gives.'
  ],
  [
    ORCHESTRATOR_TOOL_NAMES.status,
    'get_orchestrator_status shows what the orchestrator does now and what it waits on.'
  ],
  [
    ORCHESTRATOR_TOOL_NAMES.cancel,
    'stop_orchestrator stops the running answer of the orchestrator.'
  ],
  [
    LIST_WORKERS,
    'list_workers shows what runs: the live workers with their open waits, the queue and the free places.'
  ],
  [
    START_WORKER,
    'start_worker starts a worker on one task. It runs on its own and outlives the call, and a client that speaks MCP tasks follows it as a task.'
  ],
  [MESSAGE_WORKER, 'message_worker steers a live worker.'],
  [
    ANSWER_WORKER,
    'answer_worker answers an open wait of a worker, the reply it sleeps on included.'
  ],
  [
    STOP_WORKER,
    'stop_worker stops the running turn of a worker, and a message wakes it.'
  ],
  [
    CONSOLE_TOOL_NAMES.board,
    'get_board shows the board of the console to a person, drawn where the client renders MCP Apps.'
  ],
  [
    CONSOLE_TOOL_NAMES.worker,
    'get_worker shows the panel of one worker to a person, drawn where the client renders MCP Apps.'
  ]
])

const CODES_LINE = `An error of a worker tool opens with one of these codes, then says what to do next: ${TOOL_ERROR_CODES.join(', ')}.`

const COLLEAGUE_LINE =
  'Only an allowed starter starts, steers, answers or stops a worker.'

type McpInstructionsParams = {
  listed: readonly string[]
  isStarter: boolean
}

export function mcpInstructions({ listed, isStarter }: McpInstructionsParams) {
  const writesOnWorkers = listed.some((name) => {
    return STARTER_ONLY_TOOLS.includes(name)
  })

  return [
    INTRO,
    ...listed.flatMap((name) => {
      const line = TOOL_LINES.get(name)

      return line === undefined ? [] : [line]
    }),
    ...(writesOnWorkers ? [CODES_LINE] : []),
    ...(isStarter ? [] : [COLLEAGUE_LINE])
  ].join('\n')
}
