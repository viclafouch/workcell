import type { HarnessMcpServerOptions } from '@tanstack/ai-mcp/harness'
import { TOOL_ERROR_CODES } from '#/host/failure-codes.ts'
import { CONSOLE_TOOL_NAMES } from '#/mcp-server/console-tool-names.ts'
import { BOT_TOOL_NAMES, STARTER_ONLY_TOOLS } from '#/mcp-server/mcp-tools.ts'
import {
  ANSWER_WORKER,
  LIST_WORKERS,
  MESSAGE_WORKER,
  START_WORKER,
  STOP_WORKER
} from '#/orchestrator/worker-tools.ts'

export const MCP_BOT_TOOLS = {
  chat: {
    name: BOT_TOOL_NAMES.chat,
    title: 'Ask the bot',
    description:
      'Ask the bot of the project about its code or its work, and wait for its answer. A message sent while it answers waits its turn. It writes to the bot only, never to a worker.'
  },
  resolve: {
    name: BOT_TOOL_NAMES.resolve,
    title: 'Answer the bot',
    annotations: { destructiveHint: true },
    description:
      'Answer what the bot waits on, one decision per wait by its waitId: approved for an approval, payload for any other kind. It answers the bot only, never a worker.'
  },
  status: {
    name: BOT_TOOL_NAMES.status,
    title: 'Show what the bot does',
    description:
      'Show what the bot does now in your conversation: its status, its open waits and its queued messages. It shows the bot only, not the workers.'
  },
  cancel: {
    name: BOT_TOOL_NAMES.cancel,
    title: 'Stop the bot',
    description:
      'Stop the running answer of the bot in your conversation. The conversation stays, and a new message starts it again. It stops the bot only, never a worker.',
    annotations: { destructiveHint: false }
  },
  steer: false,
  approve: false,
  reject: false,
  answer: false
} satisfies HarnessMcpServerOptions['tools']

const INTRO =
  'This server drives the coding agents of a project: a bot that answers on its code and its work, and workers that each take one task to a merged pull request in a sandbox of their own.'

const TOOL_LINES = new Map<string, string>([
  [
    BOT_TOOL_NAMES.chat,
    'ask_bot asks the bot about the code or the work, in a conversation of your own.'
  ],
  [
    BOT_TOOL_NAMES.resolve,
    'answer_bot answers what the bot waits on, by the waitId its answer gives.'
  ],
  [
    BOT_TOOL_NAMES.status,
    'get_bot_status shows what the bot does now and what it waits on.'
  ],
  [BOT_TOOL_NAMES.cancel, 'stop_bot stops the running answer of the bot.'],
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
