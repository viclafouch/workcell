import { mkdir, mkdtempDisposable, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  Client,
  StreamableHTTPClientTransport
} from '@modelcontextprotocol/client'
import { createMCPServer } from '@tanstack/ai-mcp/server'
import type {
  PullRequestDetails,
  PullRequests,
  QueueRow,
  TicketDetails,
  Tracker,
  WorkerView
} from '@workcell/core'
import { createLiveRows } from '@workcell/core/live'
import { consoleRoute, type ConsoleOptions } from '#/service/console.ts'
import {
  silentLogger,
  testConsoleWorkcell,
  WORKER_VIEW
} from './console-workcell.ts'

const MCP_URL = new URL('http://127.0.0.1/mcp')

const PANEL_URI = 'ui://workcell/console.html'

const APP_MIME_TYPE = 'text/html;profile=mcp-app'

const RUNNING_WORKER: WorkerView = { ...WORKER_VIEW, subject: 'TASK-7' }

const DONE_WORKER: WorkerView = {
  ...WORKER_VIEW,
  threadId: 'done-thread',
  name: 'Bravo',
  topic: 'TASK-5',
  subject: 'TASK-5',
  phase: 'finished',
  spentUsd: 0.8,
  pullRequest: undefined,
  branch: undefined,
  outcome: { value: 'success', changedAt: Date.parse('2026-12-16T10:00:00Z') }
}

const DONE_TICKET: TicketDetails = {
  key: 'TASK-5',
  title: 'Fix the footer',
  url: 'https://tracker.example/TASK-5',
  state: { name: 'Done', category: 'closed' },
  labels: [],
  assignees: [],
  description: ''
}

const QUEUE: QueueRow[] = [
  {
    key: 'TASK-9',
    title: 'Add a dark theme',
    url: 'https://tracker.example/TASK-9',
    state: { name: 'Todo', category: 'open' },
    labels: [],
    assignees: [],
    place: 0
  },
  {
    key: 'TASK-8',
    title: 'Rename the settings page',
    url: 'https://tracker.example/TASK-8',
    state: { name: 'Todo', category: 'open' },
    labels: [],
    assignees: [],
    blocker: 'No repository label.',
    place: 1
  }
]

const TICKET: TicketDetails = {
  key: 'TASK-7',
  title: 'Fix the login redirect',
  url: 'https://tracker.example/TASK-7',
  state: { name: 'In Progress', category: 'open' },
  labels: [{ name: 'bug' }],
  assignees: [{ name: 'Ada' }],
  description: 'The sign-in page drops the requested path.'
}

const PULL_REQUEST: PullRequestDetails = {
  key: '#7',
  title: 'Keep the requested path through sign-in',
  url: 'https://example.com/acme/app/pull/7',
  description: 'Sends the visitor back to the page they asked for.',
  state: 'open',
  assignees: [],
  labels: [],
  reviewers: [],
  base: 'main',
  head: 'task-7-fix',
  headCommit: 'a1b2c3d',
  commitCount: 2,
  commentCount: 0,
  updatedAt: '2026-12-17T09:00:00Z',
  additions: 12,
  deletions: 3,
  checks: [
    { name: 'lint', state: 'failure' },
    { name: 'unit tests', state: 'success' }
  ],
  checkCounts: {
    pending: 0,
    success: 1,
    failure: 1,
    cancelled: 0,
    skipped: 0,
    neutral: 0
  },
  files: [
    {
      path: 'src/auth/redirect.ts',
      status: 'modified',
      additions: 12,
      deletions: 3
    }
  ],
  fileCount: 1
}

const toolMetaSchema = z.object({
  ui: z.object({ resourceUri: z.string() })
})

function testTracker(): Tracker {
  const queue = createLiveRows<QueueRow>({
    id: 'test/queue',
    getKey: ({ key }) => {
      return key
    }
  })
  queue.replace(QUEUE)
  const tickets = createLiveRows<TicketDetails>({
    id: 'test/tickets',
    getKey: ({ key }) => {
      return key
    }
  })

  return {
    name: 'Tracker',
    queue: queue.live,
    tickets: tickets.live,
    ticket: async (key) => {
      return (
        [TICKET, DONE_TICKET].find((ticket) => {
          return ticket.key === key
        }) ?? null
      )
    }
  }
}

const TEST_PULL_REQUESTS: PullRequests = {
  read: async (url) => {
    return url === PULL_REQUEST.url ? PULL_REQUEST : null
  },
  diff: async () => {
    return null
  },
  repositoryUrl: (repository) => {
    return `https://example.com/${repository}`
  },
  branchUrl: ({ repository, branch }) => {
    return `https://example.com/${repository}/tree/${branch}`
  }
}

type ToolResultParams = { content: unknown }

function textOf({ content }: ToolResultParams) {
  return z
    .array(z.object({ text: z.string() }).partial())
    .parse(content)
    .map(({ text }) => {
      return text ?? ''
    })
    .join('\n')
}

type ConnectToThePanelParams = {
  brand?: ConsoleOptions['brand']
  workers?: WorkerView[]
}

async function connectToThePanel({
  brand,
  workers = [RUNNING_WORKER, DONE_WORKER]
}: ConnectToThePanelParams = {}) {
  const testWorkcell = await testConsoleWorkcell({
    viewWorkers: async () => {
      return workers
    }
  })
  const route = await consoleRoute({
    logger: silentLogger,
    brand,
    workcell: testWorkcell.workcell,
    tracker: testTracker(),
    pullRequests: TEST_PULL_REQUESTS
  })
  const server = createMCPServer({
    name: 'test-host',
    version: '1.0.0',
    setup: route.mcpApp
  })
  const client = new Client({ name: 'test-chat-client', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(MCP_URL, {
      fetch: async (url, init) => {
        return server.fetch(new Request(url, init))
      }
    })
  )

  return Object.assign(client, {
    [Symbol.asyncDispose]: async () => {
      await client.close()
      await testWorkcell[Symbol.asyncDispose]()
    }
  })
}

describe('the board and the panel of a worker as MCP Apps', () => {
  it('lists show_board and show_worker as read-only tools whose results open the console', async () => {
    await using client = await connectToThePanel()

    const { tools } = await client.listTools()
    const shown = tools
      .filter(({ name }) => {
        return name.startsWith('show_')
      })
      .map(({ name, annotations, _meta }) => {
        return {
          name,
          readOnly: annotations?.readOnlyHint,
          resourceUri: toolMetaSchema.parse(_meta).ui.resourceUri
        }
      })

    expect(shown).toStrictEqual([
      { name: 'show_board', readOnly: true, resourceUri: PANEL_URI },
      { name: 'show_worker', readOnly: true, resourceUri: PANEL_URI }
    ])
  })

  it('shows the board: the workers at work against the capacity, the queue and the tasks done, as board data and as text', async () => {
    await using client = await connectToThePanel()

    const result = await client.callTool({ name: 'show_board', arguments: {} })

    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({
      capacity: 2,
      inProgress: [
        {
          worker: { name: 'Alpha' },
          ticket: { key: 'TASK-7' },
          pullRequest: { key: '#7' }
        }
      ],
      queue: {
        tracker: 'Tracker',
        tickets: [{ key: 'TASK-9' }, { key: 'TASK-8' }]
      },
      done: [{ worker: { name: 'Bravo' }, ticket: { key: 'TASK-5' } }],
      doneTotals: { count: 1, spentUsd: 0.8 }
    })
    expect(textOf(result)).toBe(
      [
        'At work: 1 of 2 places.',
        '- Alpha (Running) on TASK-7, Fix the login redirect. Now: Runs pnpm test. Pull request #7 (Open): Checks failed. It spent $1.50 of its $5.00 budget.',
        'Waiting in Tracker: 2 tickets.',
        '1. TASK-9, Add a dark theme.',
        '- TASK-8, Rename the settings page. It cannot start: No repository label.',
        'Done in 7 days: 1 task, $0.80.',
        '- Bravo (Done) on TASK-5, Fix the footer. It spent $0.80.'
      ].join('\n')
    )
  })

  it('shows a running worker with its ticket, its pull request, its checks and its spend, as panel data and as text', async () => {
    await using client = await connectToThePanel()

    const result = await client.callTool({
      name: 'show_worker',
      arguments: { worker: 'Alpha' }
    })

    expect(result.isError).toBeUndefined()
    expect(result.structuredContent).toMatchObject({
      worker: { name: 'Alpha', spentUsd: 1.5, budgetUsd: 5 },
      ticket: { tracker: 'Tracker', ticket: { key: 'TASK-7' } },
      pullRequest: { pullRequest: { key: '#7', checks: PULL_REQUEST.checks } }
    })
    expect(textOf(result)).toBe(
      [
        'Alpha: Running. It runs a command or edits a file in its sandbox.',
        'It spent $1.50 of its $5.00 budget.',
        'It works in acme/app, on the branch task-7-fix.',
        'Ticket TASK-7 (In Progress): Fix the login redirect. https://tracker.example/TASK-7',
        'Pull request #7 (Open): Keep the requested path through sign-in. https://example.com/acme/app/pull/7',
        'Checks failed: 1 failed, 1 passed.',
        'Failing: lint.'
      ].join('\n')
    )
  })

  it('gives every task done in the period, beyond the cards the column of the console shows, so its count and its list agree', async () => {
    const doneWorkers = Array.from({ length: 6 }, (_, index) => {
      return {
        ...DONE_WORKER,
        threadId: `done-${index}`,
        name: `Done ${index}`,
        subject: undefined,
        outcome: { value: 'success' as const, changedAt: index }
      }
    })
    await using client = await connectToThePanel({ workers: doneWorkers })

    const result = await client.callTool({ name: 'show_board', arguments: {} })

    expect(result.structuredContent).toMatchObject({
      done: doneWorkers.toReversed().map(({ name }) => {
        return { worker: { name } }
      }),
      doneTotals: { count: 6 }
    })
  })

  it('serves the panel as one HTML page that holds its own scripts and styles', async () => {
    await using client = await connectToThePanel()

    const { contents } = await client.readResource({ uri: PANEL_URI })
    const [page] = z
      .tuple([
        z.object({ uri: z.string(), mimeType: z.string(), text: z.string() })
      ])
      .parse(contents)
    const html = page.text

    expect(page).toMatchObject({ uri: PANEL_URI, mimeType: APP_MIME_TYPE })
    expect({
      isOnePage: /^<!doctype html>/iu.test(html),
      holdsItsScript: /<script type="module"[^>]*>[^<]/u.test(html),
      holdsItsStyle: /<style[^>]*>[^<]/u.test(html),
      loadsAnyFile: /<(script|link)[^>]+(src|href)=/iu.test(html)
    }).toStrictEqual({
      isOnePage: true,
      holdsItsScript: true,
      holdsItsStyle: true,
      loadsAnyFile: false
    })
  })

  it('shows a worker by its thread id, the way the board opens it', async () => {
    await using client = await connectToThePanel()

    const result = await client.callTool({
      name: 'show_worker',
      arguments: { worker: 'done-thread' }
    })

    expect(result.structuredContent).toMatchObject({
      worker: { name: 'Bravo', threadId: 'done-thread' }
    })
  })

  it('paints the brand inside the page, its fonts included, since the frame of a client reaches no file of the host', async () => {
    await using folder = await mkdtempDisposable(join(tmpdir(), 'brand-'))
    await mkdir(join(folder.path, 'assets', 'fonts'), { recursive: true })
    await writeFile(join(folder.path, 'assets', 'fonts', 'brand.woff2'), 'wOF2')
    await writeFile(
      join(folder.path, 'brand.css'),
      "@font-face { font-family: Brand; src: url('/brand/assets/fonts/brand.woff2') format('woff2'); }"
    )
    await using client = await connectToThePanel({
      brand: {
        name: 'Acme',
        stylesheets: [pathToFileURL(join(folder.path, 'brand.css'))],
        assets: pathToFileURL(join(folder.path, 'assets'))
      }
    })

    const { contents } = await client.readResource({ uri: PANEL_URI })
    const [page] = z.tuple([z.object({ text: z.string() })]).parse(contents)

    expect({
      inlinesTheFont: page.text.includes(
        'url("data:font/woff2;base64,d09GMg==")'
      ),
      reachesTheHost: page.text.includes('/brand/assets/')
    }).toStrictEqual({ inlinesTheFont: true, reachesTheHost: false })
  })

  it('names the workers it shows when it gets a name it does not know, as a tool error', async () => {
    await using client = await connectToThePanel()

    const result = await client.callTool({
      name: 'show_worker',
      arguments: { worker: 'Omega' }
    })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toBe(
      'No worker is named Omega. The workers it can show: Alpha, Bravo.'
    )
  })
})
