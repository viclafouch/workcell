import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE
} from '@modelcontextprotocol/ext-apps/server'
import type { McpServer } from '@modelcontextprotocol/server'
import { StartRefusalError } from '@workcell/core'
import { CONSOLE_TOOL_NAMES } from '@workcell/core/client'
import { CONSOLE_APP_URI } from '#/constants/console-app.ts'
import { boardText, readBoard } from './board-read.ts'
import type { ConsoleContext } from './console-context.ts'
import { inlineBrandStyleOf, type ConsoleBrandOptions } from './serve-brand.ts'
import {
  readWorkerPanel,
  UnknownWorkerError,
  workerPanelText
} from './worker-panel.ts'

const PAGE = new URL('../../dist/mcp-app/index.html', import.meta.url)

const BUILD_COMMAND = 'pnpm --filter @workcell/console build'

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true
}

const getWorkerInputSchema = z
  .object({
    worker: z
      .string()
      .min(1)
      .describe('The worker to show: its name or its thread id.')
  })
  .strict()

class ConsoleAppNotBuiltError extends StartRefusalError {
  constructor() {
    super(
      `The console has no build to serve as an MCP App. Run \`${BUILD_COMMAND}\`, then start the host again.`,
      { buildCommand: BUILD_COMMAND }
    )
    this.name = 'ConsoleAppNotBuiltError'
  }
}

const readPage = async () => {
  try {
    return await readFile(PAGE, 'utf8')
  } catch {
    throw new ConsoleAppNotBuiltError()
  }
}

export const loadConsoleAppPage = async (brand: ConsoleBrandOptions) => {
  const [page, brandStyle] = await Promise.all([
    readPage(),
    inlineBrandStyleOf(brand)
  ])

  return page.replace('</head>', () => {
    return `${brandStyle}</head>`
  })
}

type ConsoleAppParams = {
  context: ConsoleContext
  page: string
}

const imageOriginsOf = ({ workerIdentities, chats }: ConsoleContext) => {
  const urls = [
    ...(workerIdentities ?? []).map(({ iconUrl }) => {
      return iconUrl
    }),
    ...(chats ?? []).map(({ iconUrl }) => {
      return iconUrl
    })
  ]

  return [
    ...new Set(
      urls.flatMap((url) => {
        const parsed = url === undefined ? null : URL.parse(url)

        return parsed?.protocol === 'https:' ? [parsed.origin] : []
      })
    )
  ]
}

export const consoleApp = ({ context, page }: ConsoleAppParams) => {
  const ui = {
    prefersBorder: true,
    csp: { resourceDomains: imageOriginsOf(context) }
  }

  return (server: McpServer) => {
    registerAppTool(
      server,
      CONSOLE_TOOL_NAMES.board,
      {
        title: 'Show the board',
        description:
          'Show a person the board of the console, live where the client renders MCP Apps, as text elsewhere: the workers at work, the queue and the tasks done lately. It is a view for a person, not the data of the workers.',
        inputSchema: z.object({}).strict(),
        annotations: READ_ONLY,
        _meta: { ui: { resourceUri: CONSOLE_APP_URI } }
      },
      async () => {
        const board = await readBoard(context)

        return {
          content: [{ type: 'text', text: boardText(board) }],
          structuredContent: board
        }
      }
    )
    registerAppTool(
      server,
      CONSOLE_TOOL_NAMES.worker,
      {
        title: 'Show a worker',
        description:
          'Show a person the panel of one worker, live where the client renders MCP Apps, as text elsewhere: its state, its spend against its budget, its ticket, its pull request and its checks.',
        inputSchema: getWorkerInputSchema,
        annotations: READ_ONLY,
        _meta: { ui: { resourceUri: CONSOLE_APP_URI } }
      },
      async ({ worker }) => {
        try {
          const panel = await readWorkerPanel(context, worker)

          return {
            content: [{ type: 'text', text: workerPanelText(panel) }],
            structuredContent: panel
          }
        } catch (error) {
          if (error instanceof UnknownWorkerError) {
            return {
              isError: true,
              content: [{ type: 'text', text: error.message }]
            }
          }

          throw error
        }
      }
    )
    registerAppResource(
      server,
      'The console',
      CONSOLE_APP_URI,
      {
        description:
          'The board of the console and the panel of a worker, as the console draws them.',
        _meta: { ui }
      },
      async () => {
        return {
          contents: [
            {
              uri: CONSOLE_APP_URI,
              mimeType: RESOURCE_MIME_TYPE,
              text: page,
              _meta: { ui }
            }
          ]
        }
      }
    )
  }
}
