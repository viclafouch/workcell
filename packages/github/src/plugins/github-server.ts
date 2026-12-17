import { z } from 'zod'
import {
  definePlugin,
  PermissionResources,
  PermissionRules,
  type HarnessPlugin
} from '@tanstack/ai-harness'
import {
  agentMetadataSchema,
  allowOnlyOn,
  WorkerBranch,
  commandDenialItems,
  denyCommands,
  PullRequestOpeners,
  type McpServerEntry
} from '@workcell/core'
import { splitRepository } from '#/api/github-octokit.ts'
import type { GithubReader } from '#/api/github-reader.ts'
import { PULL_REQUEST_CREATION_DENIAL } from '#/prompts/github.ts'
import { GITHUB_SECRET_NAMES } from '#/sandbox/github-egress.ts'
import { GITHUB_SERVER, githubTool } from './github-tool-name.ts'

const GITHUB_MCP_URL = 'https://api.githubcopilot.com/mcp/'

const [GITHUB_TOKEN_NAME] = GITHUB_SECRET_NAMES

const OWN_PULL_REQUEST = 'the pull request of the own branch'

const READ_TOOLS = ['pull_request_read', 'get_file_contents', 'list_commits']

const IDENTITY_TOOL = 'get_me'

const CREATE_TOOL = 'create_pull_request'

const ISSUE_WRITE_TOOL = 'issue_write'

const REPLY_TOOL = 'add_reply_to_pull_request_comment'

const REVIEW_WRITE_TOOL = 'pull_request_review_write'

const OWN_PULL_REQUEST_WRITES = [
  CREATE_TOOL,
  ISSUE_WRITE_TOOL,
  REPLY_TOOL,
  REVIEW_WRITE_TOOL
]

const repositoryInputSchema = z.looseObject({
  owner: z.string(),
  repo: z.string()
})

const createInputSchema = repositoryInputSchema.extend({
  head: z.string(),
  draft: z.boolean().optional()
})

const PULL_REQUEST_FIELDS = ['labels', 'assignees']

const issueWriteInputSchema = repositoryInputSchema.extend({
  method: z.string(),
  issue_number: z.number().optional()
})

const replyInputSchema = repositoryInputSchema.extend({
  pullNumber: z.number()
})

const REVIEW_THREAD_METHODS = ['resolve_thread', 'unresolve_thread']

const reviewWriteInputSchema = replyInputSchema.extend({
  method: z.string(),
  threadId: z.string().optional()
})

type AgentMetadata = z.infer<typeof agentMetadataSchema>

type OwnRepository = { owner: string; repo: string }

type OwnBranch = OwnRepository & { branch: string }

type OwnPullRequest = OwnRepository & { number: number }

async function ownPullRequestOf(
  own: OwnBranch | undefined,
  reader: GithubReader
): Promise<OwnPullRequest | undefined> {
  if (own === undefined) {
    return
  }

  const open = await reader.openPullRequestOf({
    repository: `${own.owner}/${own.repo}`,
    branch: own.branch
  })

  return open === undefined ? undefined : { ...own, number: open.number }
}

function isOwnPullRequest(
  input: unknown,
  pullNumber: number | undefined,
  own: OwnPullRequest | undefined
) {
  return (
    own !== undefined &&
    isOwnRepository(input, own) &&
    pullNumber === own.number
  )
}

function issueWriteTarget(input: unknown, own: OwnPullRequest | undefined) {
  const {
    method,
    issue_number: issueNumber,
    ...rest
  } = issueWriteInputSchema.parse(input)
  const fields = Object.keys(rest).filter((key) => {
    return key !== 'owner' && key !== 'repo'
  })

  return method === 'update' &&
    isOwnPullRequest(input, issueNumber, own) &&
    fields.every((field) => {
      return PULL_REQUEST_FIELDS.includes(field)
    })
    ? OWN_PULL_REQUEST
    : `${method} issue ${issueNumber ?? 'new'}`
}

function replyTarget(input: unknown, own: OwnPullRequest | undefined) {
  const { pullNumber } = replyInputSchema.parse(input)

  return isOwnPullRequest(input, pullNumber, own)
    ? OWN_PULL_REQUEST
    : `reply on pull request ${pullNumber}`
}

async function reviewWriteTarget(
  input: unknown,
  own: OwnPullRequest | undefined,
  reader: GithubReader
) {
  const { method, pullNumber, threadId } = reviewWriteInputSchema.parse(input)
  const thread =
    threadId === undefined
      ? undefined
      : await reader.reviewThreadPullRequest(threadId)
  const isOwnThread =
    own !== undefined &&
    thread?.repository === `${own.owner}/${own.repo}` &&
    thread.number === own.number

  return REVIEW_THREAD_METHODS.includes(method) &&
    isOwnPullRequest(input, pullNumber, own) &&
    isOwnThread
    ? OWN_PULL_REQUEST
    : `${method} on pull request ${pullNumber}`
}

type OwnBranchOfParams = Pick<AgentMetadata, 'repository' | 'branch'>

function ownBranchOf({ repository, branch }: OwnBranchOfParams) {
  return repository === undefined || branch === undefined
    ? undefined
    : { ...splitRepository(repository), branch }
}

function isOwnRepository(input: unknown, own: OwnRepository) {
  const { owner, repo } = repositoryInputSchema.parse(input)

  return owner === own.owner && repo === own.repo
}

function createTarget(input: unknown, own: OwnBranch | undefined) {
  const { head, draft } = createInputSchema.parse(input)

  return own !== undefined &&
    isOwnRepository(input, own) &&
    head === own.branch &&
    draft !== true
    ? OWN_PULL_REQUEST
    : `open a pull request from ${head}`
}

function ownPullRequestRules(tools: readonly string[]) {
  return tools.flatMap((tool) => {
    return allowOnlyOn({
      tool: githubTool(tool),
      resource: OWN_PULL_REQUEST,
      kind: 'execute'
    })
  })
}

type GithubServerParams = { secretName?: string; skills?: boolean } & (
  | { access: 'pull-request'; reader: GithubReader }
  | { access: 'read'; repositories: readonly string[] }
)

const LISTED_REPOSITORY = 'a repository of the list'

function readTarget(input: unknown, repositories: readonly string[]) {
  const { owner, repo } = repositoryInputSchema.parse(input)

  return repositories.includes(`${owner}/${repo}`)
    ? LISTED_REPOSITORY
    : `read ${owner}/${repo}`
}

function readRules(repositories: readonly string[]) {
  return definePlugin({
    name: 'workcell/github-read-rules',
    setup: () => {
      return {
        contribute: [
          ...READ_TOOLS.flatMap((tool) => {
            return allowOnlyOn({
              tool: githubTool(tool),
              resource: LISTED_REPOSITORY,
              kind: 'read'
            })
          }).map((rule) => {
            return PermissionRules.item(rule)
          }),
          PermissionResources.item(
            Object.fromEntries(
              READ_TOOLS.map((tool) => {
                return [
                  githubTool(tool),
                  {
                    commands: (input: unknown) => {
                      return [readTarget(input, repositories)]
                    }
                  }
                ]
              })
            )
          )
        ]
      }
    }
  })
}

function pullRequestRules(reader: GithubReader) {
  return definePlugin({
    name: 'workcell/github-pull-request-rules',
    metadataSchema: agentMetadataSchema,
    optionalRequires: [WorkerBranch],
    setup: (setupContext) => {
      const ownBranch = async () => {
        const entry = await setupContext.session.indexEntry()
        const metadata = entry?.metadata ?? {}
        const branch =
          metadata.branch ?? (await setupContext.getOptional(WorkerBranch)?.())

        return ownBranchOf({ repository: metadata.repository, branch })
      }
      const ownPullRequest = async () => {
        return ownPullRequestOf(await ownBranch(), reader)
      }

      return {
        contribute: [
          ...ownPullRequestRules(OWN_PULL_REQUEST_WRITES).map((rule) => {
            return PermissionRules.item(rule)
          }),
          PullRequestOpeners.item(githubTool(CREATE_TOOL)),
          ...commandDenialItems(
            denyCommands(PULL_REQUEST_CREATION_DENIAL, [
              'gh pr create',
              'gh pr create *'
            ])
          ),
          PermissionResources.item({
            [githubTool(CREATE_TOOL)]: {
              commands: async (input) => {
                return [createTarget(input, await ownBranch())]
              }
            },
            [githubTool(ISSUE_WRITE_TOOL)]: {
              commands: async (input) => {
                return [issueWriteTarget(input, await ownPullRequest())]
              }
            },
            [githubTool(REPLY_TOOL)]: {
              commands: async (input) => {
                return [replyTarget(input, await ownPullRequest())]
              }
            },
            [githubTool(REVIEW_WRITE_TOOL)]: {
              commands: async (input) => {
                return [
                  await reviewWriteTarget(input, await ownPullRequest(), reader)
                ]
              }
            }
          })
        ]
      }
    }
  })
}

type GithubAccess = {
  kept: readonly string[]
  headers: Readonly<Record<string, string>>
  rules: HarnessPlugin
}

function accessOf(params: GithubServerParams): GithubAccess {
  return params.access === 'read'
    ? {
        kept: READ_TOOLS,
        headers: { 'X-MCP-Readonly': 'true' },
        rules: readRules(params.repositories)
      }
    : {
        kept: [...READ_TOOLS, IDENTITY_TOOL, ...OWN_PULL_REQUEST_WRITES],
        headers: {},
        rules: pullRequestRules(params.reader)
      }
}

const SKILLS_HEADERS = { 'X-MCP-Features': 'skills' }

export function githubServer(params: GithubServerParams) {
  const { kept, headers, rules } = accessOf(params)

  return {
    [GITHUB_SERVER]: {
      url: GITHUB_MCP_URL,
      secretName: params.secretName ?? GITHUB_TOKEN_NAME,
      headers: {
        ...headers,
        ...(params.skills === true ? SKILLS_HEADERS : {}),
        'X-MCP-Tools': kept.join(','),
        'X-MCP-Lockdown': 'true'
      },
      tools: kept,
      allow: kept,
      plugins: [rules],
      skills: params.skills
    } satisfies McpServerEntry
  }
}
