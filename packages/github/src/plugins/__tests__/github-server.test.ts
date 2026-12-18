import { http, HttpResponse } from 'msw/http'
import { setupServer } from 'msw/node'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import { definePlugin, type PermissionMode } from '@tanstack/ai-harness'
import { createMCPServer } from '@tanstack/ai-mcp/server'
import {
  handSkillServers,
  mcpServers,
  mcpSkillSource,
  WorkerBranch,
  type WorkerMetadata
} from '@workcell/core'
import {
  createHostFreeSandbox,
  runWorkerToolCall,
  type ToolCall
} from '@workcell/core/testing'
import {
  refuseInvalidQuery,
  testOctokit
} from '#/api/__tests__/test-octokit.ts'
import { createGithubReader } from '#/api/github-reader.ts'
import { githubServer } from '#/plugins/github-server.ts'
import { pullRequestMergeGate } from '#/plugins/merge-gate.ts'

const GITHUB_TOKEN = 'github_pat_server_test_token'

const GITHUB_SECRET = 'GITHUB_TOKEN'

const OWN_BRANCH = 'task-12-fix-the-login'

const OWN_PULL_REQUEST = 12

const OTHER_PULL_REQUEST = 13

const RULE_DENIAL = 'denied_by_rule: A permission rule denies this tool.'

const PLAN_DENIAL = 'This tool is not allowed in plan mode.'

const OWN_PULL_REQUEST_CREATION = {
  owner: 'acme',
  repo: 'app',
  head: OWN_BRANCH,
  base: 'main',
  title: 'fix(web): keep the session after a reload'
}

const WORKER_METADATA: WorkerMetadata = {
  name: 'Alpha',
  task: 'Fix the login.',
  repository: 'acme/app',
  branch: OWN_BRANCH
}

type ServerCall = { tool: string; input: unknown }

const githubCalls: ServerCall[] = []

let mcpHeaders: Headers

function fakeGithubTool(
  name: string,
  inputSchema: z.ZodObject,
  readOnlyHint = false
) {
  return toolDefinition({
    name,
    description: `The ${name} tool of GitHub.`,
    inputSchema,
    metadata: { annotations: { readOnlyHint } }
  }).server(async (input) => {
    githubCalls.push({ tool: name, input })

    return { ok: true }
  })
}

const repository = { owner: z.string(), repo: z.string() }

const fakeGithub = createMCPServer({
  name: 'github',
  version: '1.0.0',
  tools: [
    fakeGithubTool(
      'pull_request_read',
      z.object({ ...repository, method: z.string(), pullNumber: z.number() }),
      true
    ),
    fakeGithubTool(
      'get_file_contents',
      z.object({ ...repository, path: z.string() }),
      true
    ),
    fakeGithubTool(
      'create_pull_request',
      z.object({
        ...repository,
        head: z.string(),
        base: z.string(),
        title: z.string(),
        draft: z.boolean().optional()
      })
    ),
    fakeGithubTool(
      'issue_write',
      z.looseObject({
        ...repository,
        method: z.string(),
        issue_number: z.number().optional()
      })
    ),
    fakeGithubTool(
      'add_reply_to_pull_request_comment',
      z.object({
        ...repository,
        commentId: z.number(),
        pullNumber: z.number(),
        body: z.string()
      })
    ),
    fakeGithubTool(
      'pull_request_review_write',
      z.object({
        ...repository,
        method: z.string(),
        pullNumber: z.number(),
        threadId: z.string().optional()
      })
    ),
    fakeGithubTool(
      'merge_pull_request',
      z.object({ ...repository, pullNumber: z.number() })
    ),
    fakeGithubTool('delete_file', z.object({ ...repository, path: z.string() }))
  ]
})

const network = setupServer(
  http.all('https://api.githubcopilot.com/mcp/', ({ request }) => {
    if (request.headers.get('authorization') !== `Bearer ${GITHUB_TOKEN}`) {
      return new HttpResponse(null, { status: 401 })
    }

    mcpHeaders = request.headers

    return fakeGithub.fetch(request)
  }),
  http.post('https://api.github.com/graphql', async ({ request }) => {
    const { query, variables } = graphqlBodySchema.parse(await request.json())
    const number = REVIEW_THREADS.get(variables.id)

    return (
      refuseInvalidQuery(query) ??
      HttpResponse.json({
        data: {
          node:
            number === undefined
              ? null
              : {
                  pullRequest: {
                    number,
                    repository: { nameWithOwner: 'acme/app' }
                  }
                }
        }
      })
    )
  }),
  http.get('https://api.github.com/repos/acme/app/pulls', ({ request }) => {
    const head = new URL(request.url).searchParams.get('head')

    return HttpResponse.json(
      head === `acme:${OWN_BRANCH}`
        ? [
            {
              html_url: `https://github.com/acme/app/pull/${OWN_PULL_REQUEST}`,
              number: OWN_PULL_REQUEST
            }
          ]
        : []
    )
  })
)

const REVIEW_THREADS = new Map([
  ['PRRT_1', OWN_PULL_REQUEST],
  ['PRRT_2', OTHER_PULL_REQUEST],
  ['PRRT_OTHER', OTHER_PULL_REQUEST]
])

const graphqlBodySchema = z.object({
  query: z.string(),
  variables: z.object({ id: z.string() })
})

let hostFree: Awaited<ReturnType<typeof createHostFreeSandbox>>

function workerBranchOn(branch: string) {
  return definePlugin({
    name: 'test/worker-branch',
    provides: [WorkerBranch],
    setup: (setupContext) => {
      setupContext.provide(WorkerBranch, async () => {
        return branch
      })
    }
  })
}

function workerServer(skills?: boolean) {
  return githubServer({
    secretName: GITHUB_SECRET,
    access: 'pull-request',
    reader: createGithubReader(testOctokit(GITHUB_TOKEN)),
    skills
  })
}

function quietLog() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

async function runWorkerCall(toolCall: ToolCall, mode: PermissionMode) {
  return runWorkerToolCall({
    hostFree,
    toolCall,
    mode,
    search: 'github pull request file',
    metadata: WORKER_METADATA,
    plugins: mcpServers({
      servers: workerServer(),
      secrets: { [GITHUB_SECRET]: GITHUB_TOKEN },
      unruledWrite: 'deny'
    })
  })
}

describe('the pull request a worker opens through the GitHub server', () => {
  beforeAll(async () => {
    network.listen({ onUnhandledFrame: 'error' })
    hostFree = await createHostFreeSandbox()

    return async () => {
      network.close()
      await hostFree.destroy()
    }
  })

  beforeEach(() => {
    githubCalls.length = 0
    mcpHeaders = new Headers()
  })

  it('opens the pull request of its own branch through the GitHub server', async () => {
    const pullRequest = {
      owner: 'acme',
      repo: 'app',
      head: OWN_BRANCH,
      base: 'main',
      title: 'fix(web): keep the session after a reload'
    }

    await runWorkerCall(
      { name: 'github_create_pull_request', input: pullRequest },
      'bypass'
    )

    expect(githubCalls).toStrictEqual([
      { tool: 'create_pull_request', input: pullRequest }
    ])
  })

  it('opens the pull request of the branch its sandbox is on, before the host records that branch', async () => {
    const { branch: _recordedLater, ...metadataBeforeTheFirstSave } =
      WORKER_METADATA

    await runWorkerToolCall({
      hostFree,
      toolCall: {
        name: 'github_create_pull_request',
        input: OWN_PULL_REQUEST_CREATION
      },
      mode: 'bypass',
      search: 'github pull request file',
      metadata: metadataBeforeTheFirstSave,
      plugins: [
        ...mcpServers({
          servers: workerServer(),
          secrets: { [GITHUB_SECRET]: GITHUB_TOKEN },
          unruledWrite: 'deny'
        }),
        workerBranchOn(OWN_BRANCH)
      ]
    })

    expect(githubCalls).toStrictEqual([
      { tool: 'create_pull_request', input: OWN_PULL_REQUEST_CREATION }
    ])
  })

  it.each([
    {
      name: 'a pull request from another branch',
      input: { ...OWN_PULL_REQUEST_CREATION, head: 'task-13-other' }
    },
    {
      name: 'a pull request in another repository',
      input: { ...OWN_PULL_REQUEST_CREATION, repo: 'api' }
    },
    {
      name: 'a draft pull request',
      input: { ...OWN_PULL_REQUEST_CREATION, draft: true }
    }
  ])('refuses $name', async ({ input }) => {
    const { result } = await runWorkerCall(
      { name: 'github_create_pull_request', input },
      'bypass'
    )

    expect(result).toContain(RULE_DENIAL)
    expect(githubCalls).toStrictEqual([])
  })

  it('refuses gh pr create in the sandbox, and names the GitHub tool that opens the pull request', async () => {
    const { result } = await runWorkerToolCall({
      hostFree,
      toolCall: {
        name: 'bash',
        input: {
          command: `gh pr create --base main --head ${OWN_BRANCH} --title "fix: the login" --body "It fixes the login."`
        }
      },
      mode: 'bypass',
      metadata: WORKER_METADATA,
      plugins: mcpServers({
        servers: workerServer(),
        secrets: { [GITHUB_SECRET]: GITHUB_TOKEN },
        unruledWrite: 'deny'
      })
    })

    expect(result).toContain(RULE_DENIAL)
    expect(result).toContain('github_create_pull_request')
  })
})

describe('the GitHub server of a worker', () => {
  beforeAll(async () => {
    network.listen({ onUnhandledFrame: 'error' })
    hostFree = await createHostFreeSandbox()

    return async () => {
      network.close()
      await hostFree.destroy()
    }
  })

  beforeEach(() => {
    githubCalls.length = 0
    mcpHeaders = new Headers()
  })

  it('sets the labels and the assignees of its own pull request', async () => {
    const update = {
      owner: 'acme',
      repo: 'app',
      method: 'update',
      issue_number: OWN_PULL_REQUEST,
      labels: ['show'],
      assignees: ['octocat']
    }

    await runWorkerCall({ name: 'github_issue_write', input: update }, 'bypass')

    expect(githubCalls).toStrictEqual([{ tool: 'issue_write', input: update }])
  })

  it.each([
    {
      name: 'another pull request',
      input: { issue_number: 13, labels: ['show'] }
    },
    {
      name: 'the title of its own pull request',
      input: { issue_number: OWN_PULL_REQUEST, title: 'Another title' }
    },
    {
      name: 'a new issue',
      input: { method: 'create', title: 'A new issue' }
    }
  ])('refuses to write $name', async ({ input }) => {
    const { result } = await runWorkerCall(
      {
        name: 'github_issue_write',
        input: { owner: 'acme', repo: 'app', method: 'update', ...input }
      },
      'bypass'
    )

    expect(result).toContain(RULE_DENIAL)
    expect(githubCalls).toStrictEqual([])
  })

  it('replies on and resolves a review thread of its own pull request', async () => {
    const reply = {
      owner: 'acme',
      repo: 'app',
      commentId: 7,
      pullNumber: OWN_PULL_REQUEST,
      body: 'Fixed in a1b2c3d.'
    }
    const resolve = {
      owner: 'acme',
      repo: 'app',
      method: 'resolve_thread',
      pullNumber: OWN_PULL_REQUEST,
      threadId: 'PRRT_1'
    }

    await runWorkerCall(
      { name: 'github_add_reply_to_pull_request_comment', input: reply },
      'bypass'
    )
    await runWorkerCall(
      { name: 'github_pull_request_review_write', input: resolve },
      'bypass'
    )

    expect(githubCalls).toStrictEqual([
      { tool: 'add_reply_to_pull_request_comment', input: reply },
      { tool: 'pull_request_review_write', input: resolve }
    ])
  })

  it.each([
    {
      name: 'a reply on another pull request',
      toolCall: {
        name: 'github_add_reply_to_pull_request_comment',
        input: {
          owner: 'acme',
          repo: 'app',
          commentId: 7,
          pullNumber: 13,
          body: 'Done.'
        }
      }
    },
    {
      name: 'a resolve on another pull request',
      toolCall: {
        name: 'github_pull_request_review_write',
        input: {
          owner: 'acme',
          repo: 'app',
          method: 'resolve_thread',
          pullNumber: 13,
          threadId: 'PRRT_2'
        }
      }
    },
    {
      name: 'a resolve of the thread of another pull request under its own number',
      toolCall: {
        name: 'github_pull_request_review_write',
        input: {
          owner: 'acme',
          repo: 'app',
          method: 'resolve_thread',
          pullNumber: OWN_PULL_REQUEST,
          threadId: 'PRRT_OTHER'
        }
      }
    },
    {
      name: 'a review of its own pull request',
      toolCall: {
        name: 'github_pull_request_review_write',
        input: {
          owner: 'acme',
          repo: 'app',
          method: 'create',
          pullNumber: OWN_PULL_REQUEST
        }
      }
    }
  ])('refuses $name', async ({ toolCall }) => {
    const { result } = await runWorkerCall(toolCall, 'bypass')

    expect(result).toContain(RULE_DENIAL)
    expect(githubCalls).toStrictEqual([])
  })

  it('never merges through the GitHub server, even when a distribution keeps its merge tool', async () => {
    const { github } = workerServer()
    const merge = {
      name: 'github_merge_pull_request',
      input: { owner: 'acme', repo: 'app', pullNumber: OWN_PULL_REQUEST }
    }
    const { result } = await runWorkerToolCall({
      hostFree,
      toolCall: merge,
      mode: 'bypass',
      search: 'merge pull request',
      metadata: WORKER_METADATA,
      plugins: [
        ...mcpServers({
          servers: {
            github: {
              ...github,
              tools: [...github.tools, 'merge_pull_request'],
              allow: [...github.allow, 'merge_pull_request']
            }
          },
          secrets: { [GITHUB_SECRET]: GITHUB_TOKEN },
          unruledWrite: 'deny'
        }),
        pullRequestMergeGate
      ]
    })

    expect(result).toContain('the host merges the pull request')
    expect(githubCalls).toStrictEqual([])
  })

  it('asks the GitHub server for the kept tools only, in lockdown mode', async () => {
    await runWorkerCall(
      { name: 'github_create_pull_request', input: OWN_PULL_REQUEST_CREATION },
      'bypass'
    )

    expect(mcpHeaders.get('x-mcp-tools')?.split(',').toSorted()).toStrictEqual([
      'add_reply_to_pull_request_comment',
      'create_pull_request',
      'get_file_contents',
      'get_me',
      'issue_write',
      'list_commits',
      'pull_request_read',
      'pull_request_review_write'
    ])
    expect(mcpHeaders.get('x-mcp-lockdown')).toBe('true')
    expect(mcpHeaders.get('x-mcp-features')).toBeNull()
  })

  it('asks the GitHub server for its skills when the distribution turns them on, and keeps its tools when the server serves none', async () => {
    const servers = workerServer(true)
    const secrets = { [GITHUB_SECRET]: GITHUB_TOKEN }
    const log = quietLog()
    await using stack = new AsyncDisposableStack()
    const skillSources = handSkillServers({ servers, secrets }).map((hand) => {
      return stack.use(mcpSkillSource({ ...hand, log }))
    })

    const run = await runWorkerToolCall({
      hostFree,
      toolCall: {
        name: 'github_create_pull_request',
        input: OWN_PULL_REQUEST_CREATION
      },
      mode: 'bypass',
      search: 'github pull request file',
      metadata: WORKER_METADATA,
      plugins: mcpServers({ servers, secrets, unruledWrite: 'deny' }),
      skillSources
    })

    expect(mcpHeaders.get('x-mcp-features')).toBe('skills')
    expect(githubCalls).toStrictEqual([
      { tool: 'create_pull_request', input: OWN_PULL_REQUEST_CREATION }
    ])
    expect(run.systemPrompt).not.toContain('github:')
    expect(log.warn).toHaveBeenCalledWith(
      {
        error: new Error(
          'The MCP server of the github skills does not serve the Skills extension.'
        ),
        prefix: 'github'
      },
      'The skills server is unavailable: the agents run without its skills.'
    )
  })
})

function runOrchestratorCall(toolCall: ToolCall) {
  return runWorkerToolCall({
    hostFree,
    toolCall,
    mode: 'plan',
    search: 'github pull request',
    plugins: mcpServers({
      servers: githubServer({
        secretName: GITHUB_SECRET,
        access: 'read',
        repositories: ['acme/app']
      }),
      secrets: { [GITHUB_SECRET]: GITHUB_TOKEN },
      unruledWrite: 'ask'
    })
  })
}

describe('the GitHub server of the orchestrator', () => {
  beforeAll(async () => {
    network.listen({ onUnhandledFrame: 'error' })
    hostFree = await createHostFreeSandbox()

    return async () => {
      network.close()
      await hostFree.destroy()
    }
  })

  beforeEach(() => {
    githubCalls.length = 0
    mcpHeaders = new Headers()
  })

  it('reads a pull request of a repository of the list with no question, from the read-only server', async () => {
    const read = {
      owner: 'acme',
      repo: 'app',
      method: 'get',
      pullNumber: OWN_PULL_REQUEST
    }

    const { asked } = await runOrchestratorCall({
      name: 'github_pull_request_read',
      input: read
    })

    expect(asked).toBe(false)
    expect(githubCalls).toStrictEqual([
      { tool: 'pull_request_read', input: read }
    ])
    expect(mcpHeaders.get('x-mcp-readonly')).toBe('true')
  })

  it('refuses to read a repository outside the list', async () => {
    const { result } = await runOrchestratorCall({
      name: 'github_pull_request_read',
      input: { owner: 'acme', repo: 'secret', method: 'get', pullNumber: 1 }
    })

    expect(result).toContain(PLAN_DENIAL)
    expect(githubCalls).toStrictEqual([])
  })
})
