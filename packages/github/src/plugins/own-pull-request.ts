import { z } from 'zod'
import {
  definePlugin,
  PermissionResources,
  PermissionRules
} from '@tanstack/ai-harness'
import {
  agentMetadataSchema,
  allowOnlyOn,
  commandDenialItems,
  denyCommands,
  PullRequestOpeners,
  WorkerBranch
} from '@workcell/core'
import { splitRepository } from '#/api/github-octokit.ts'
import type { GithubReader } from '#/api/github-reader.ts'
import { PULL_REQUEST_CREATION_DENIAL } from '#/prompts/github.ts'
import { githubTool } from './github-tool-name.ts'

const OWN_PULL_REQUEST = 'the pull request of the own branch'

export const IDENTITY_TOOL = 'get_me'

const CREATE_TOOL = 'create_pull_request'

const ISSUE_WRITE_TOOL = 'issue_write'

const REPLY_TOOL = 'add_reply_to_pull_request_comment'

const REVIEW_WRITE_TOOL = 'pull_request_review_write'

export const OWN_PULL_REQUEST_WRITES = [
  CREATE_TOOL,
  ISSUE_WRITE_TOOL,
  REPLY_TOOL,
  REVIEW_WRITE_TOOL
]

export const repositoryInputSchema = z.looseObject({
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

export function pullRequestRules(reader: GithubReader) {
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
