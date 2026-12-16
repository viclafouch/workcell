import { http, HttpResponse } from 'msw/http'
import { setupServer } from 'msw/node'
import { beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { z } from 'zod'
import {
  notFoundError,
  refuseInvalidQuery,
  testOctokit
} from '#/api/__tests__/test-octokit.ts'
import { githubPullRequests } from '#/pull-requests/pull-request-details.ts'

const GITHUB_TOKEN = 'github_pat_details'

const HEAD = 'a1b2c3d4e5f60000000000000000000000000000'

const CHECK_COUNTS = {
  pending: 2,
  success: 4,
  failure: 1,
  cancelled: 0,
  skipped: 1,
  neutral: 0
}

const MERGE_COMMIT = 'c0ffee0000000000000000000000000000000000'

const PULL_REQUEST_DIFF =
  'diff --git a/src/login.ts b/src/login.ts\n-old\n+new\n'

const OPEN = {
  number: 7,
  title: 'Fix the login',
  body: 'The button logs in now.',
  url: 'https://github.com/acme/app/pull/7',
  state: 'OPEN',
  isDraft: false,
  mergedAt: null,
  mergedBy: null,
  mergeCommit: null,
  closedAt: null,
  author: { login: 'octocat', avatarUrl: 'https://avatars/octocat' },
  assignees: {
    nodes: [{ login: 'octocat', avatarUrl: 'https://avatars/octocat' }]
  },
  labels: { nodes: [{ name: 'bug', color: 'd73a4a' }] },
  reviewRequests: {
    nodes: [
      {
        requestedReviewer: {
          __typename: 'User',
          login: 'monalisa',
          avatarUrl: 'https://avatars/monalisa'
        }
      },
      {
        requestedReviewer: {
          __typename: 'Team',
          name: 'Frontend',
          teamAvatarUrl: 'https://avatars/t/frontend'
        }
      }
    ]
  },
  latestReviews: {
    nodes: [
      {
        state: 'CHANGES_REQUESTED',
        author: { login: 'hubot', avatarUrl: 'https://avatars/hubot' }
      },
      {
        state: 'DISMISSED',
        author: { login: 'ghost', avatarUrl: 'https://avatars/ghost' }
      }
    ]
  },
  mergeStateStatus: 'BLOCKED',
  mergeQueueEntry: null,
  updatedAt: '2026-11-27T15:00:00Z',
  comments: { totalCount: 2 },
  commitCount: { totalCount: 3 },
  baseRefName: 'main',
  headRefName: 'fix-login',
  headRefOid: HEAD,
  additions: 12,
  deletions: 3,
  changedFiles: 2,
  files: {
    nodes: [
      {
        path: 'src/login.ts',
        changeType: 'MODIFIED',
        additions: 10,
        deletions: 3
      },
      {
        path: 'src/login.test.ts',
        changeType: 'ADDED',
        additions: 2,
        deletions: 0
      }
    ]
  },
  commits: {
    nodes: [
      {
        commit: {
          status: {
            contexts: [
              {
                context: 'deploy/preview',
                state: 'SUCCESS',
                targetUrl: 'https://preview.example/7',
                description: 'Preview ready'
              }
            ]
          },
          statusCheckRollup: {
            contexts: {
              checkRunCountsByState: [
                { state: 'SUCCESS', count: 3 },
                { state: 'IN_PROGRESS', count: 1 },
                { state: 'QUEUED', count: 1 },
                { state: 'FAILURE', count: 1 },
                { state: 'SKIPPED', count: 1 }
              ],
              statusContextCountsByState: [{ state: 'SUCCESS', count: 1 }]
            }
          }
        }
      }
    ]
  }
}

const NO_CHECKS = {
  nodes: [{ commit: { status: null, statusCheckRollup: null } }]
}

const OPEN_NUMBER = 7

const DRAFT_NUMBER = 8

const MERGED_NUMBER = 9

const CLOSED_NUMBER = 10

const QUEUED_NUMBER = 11

const RUNNING_ELSEWHERE_NUMBER = 12

const ENQUEUED_AT = '2026-11-27T10:42:00Z'

const PULL_REQUESTS = new Map<number, unknown>([
  [OPEN_NUMBER, OPEN],
  [
    QUEUED_NUMBER,
    {
      ...OPEN,
      number: QUEUED_NUMBER,
      mergeStateStatus: 'CLEAN',
      mergeQueueEntry: {
        enqueuedAt: ENQUEUED_AT,
        position: 2,
        state: 'AWAITING_CHECKS'
      }
    }
  ],
  [
    RUNNING_ELSEWHERE_NUMBER,
    {
      ...OPEN,
      number: RUNNING_ELSEWHERE_NUMBER,
      headRefOid: 'f00d000000000000000000000000000000000000',
      commits: {
        nodes: [
          {
            commit: {
              status: OPEN.commits.nodes[0]?.commit.status,
              statusCheckRollup: {
                contexts: {
                  checkRunCountsByState: [
                    { state: 'SUCCESS', count: 2 },
                    { state: 'IN_PROGRESS', count: 3 },
                    { state: 'WAITING', count: 1 }
                  ],
                  statusContextCountsByState: [
                    { state: 'SUCCESS', count: 1 },
                    { state: 'EXPECTED', count: 1 }
                  ]
                }
              }
            }
          }
        ]
      }
    }
  ],
  [DRAFT_NUMBER, { ...OPEN, number: DRAFT_NUMBER, isDraft: true }],
  [
    MERGED_NUMBER,
    {
      ...OPEN,
      number: MERGED_NUMBER,
      state: 'MERGED',
      mergedAt: '2026-11-27T15:59:42Z',
      mergedBy: { login: 'hubot', avatarUrl: 'https://avatars/hubot' },
      mergeCommit: { oid: MERGE_COMMIT },
      closedAt: '2026-11-27T15:59:42Z',
      commits: NO_CHECKS
    }
  ],
  [
    CLOSED_NUMBER,
    {
      ...OPEN,
      number: CLOSED_NUMBER,
      state: 'CLOSED',
      closedAt: '2026-11-26T10:00:00Z',
      commits: NO_CHECKS
    }
  ]
])

type FakeJob = { name: string; conclusion: string | null; attempt?: number }

const FAKE_RUNS = [
  {
    id: 'older-lint',
    workflow_id: 1,
    run_attempt: 1,
    jobs: [{ name: 'Lint', conclusion: 'failure' }]
  },
  {
    id: 'lint',
    workflow_id: 1,
    run_attempt: 2,
    jobs: [
      { name: 'Lint', conclusion: 'failure' },
      { name: 'Lint', conclusion: 'success', attempt: 2 }
    ]
  },
  {
    id: 'test',
    workflow_id: 2,
    run_attempt: 1,
    jobs: [{ name: 'Test', conclusion: null }]
  }
] satisfies {
  id: string
  workflow_id: number
  run_attempt: number
  jobs: FakeJob[]
}[]

const RUNS = FAKE_RUNS.map(({ id, workflow_id, run_attempt }, index) => {
  return {
    id: index + 1,
    workflow_id,
    event: 'pull_request',
    run_attempt,
    name: id
  }
})

const jobUrl = (run: string, index: number) => {
  return `https://github.com/acme/app/actions/runs/${run}/job/${index}`
}

const JOBS = new Map(
  FAKE_RUNS.map(({ id, jobs }, runIndex) => {
    return [
      String(runIndex + 1),
      jobs.map(({ name, conclusion, attempt = 1 }: FakeJob, index) => {
        return {
          name,
          status: conclusion === null ? 'in_progress' : 'completed',
          conclusion,
          run_attempt: attempt,
          html_url: jobUrl(id, index)
        }
      })
    ]
  })
)

const graphqlSchema = z.object({
  query: z.string(),
  variables: z.object({
    owner: z.string(),
    name: z.string(),
    number: z.number()
  })
})

const fakeActions = { isRefused: false }

const refusedActions = () => {
  return HttpResponse.json(
    { message: 'Resource not accessible by personal access token' },
    { status: 403 }
  )
}

const network = setupServer(
  http.post('https://api.github.com/graphql', async ({ request }) => {
    const { query, variables } = graphqlSchema.parse(await request.json())
    const pullRequest = PULL_REQUESTS.get(variables.number)

    return (
      refuseInvalidQuery(query) ??
      (pullRequest === undefined
        ? HttpResponse.json({
            data: { repository: { pullRequest: null } },
            errors: [
              notFoundError(
                ['repository', 'pullRequest'],
                `Could not resolve to a PullRequest with the number of ${variables.number}.`
              )
            ]
          })
        : HttpResponse.json({ data: { repository: { pullRequest } } }))
    )
  }),
  http.get(
    'https://api.github.com/repos/acme/app/actions/runs',
    ({ request }) => {
      if (fakeActions.isRefused) {
        return refusedActions()
      }

      const headSha = new URL(request.url).searchParams.get('head_sha')

      return HttpResponse.json(
        headSha === HEAD
          ? { total_count: RUNS.length, workflow_runs: RUNS }
          : { total_count: 0, workflow_runs: [] }
      )
    }
  ),
  http.get(
    'https://api.github.com/repos/acme/app/actions/runs/:runId/jobs',
    ({ params, request }) => {
      const jobs = JOBS.get(String(params.runId)) ?? []

      return new URL(request.url).searchParams.get('filter') === 'all'
        ? HttpResponse.json({ total_count: jobs.length, jobs })
        : HttpResponse.json({ message: 'Read every attempt' }, { status: 422 })
    }
  ),
  http.get(
    'https://api.github.com/repos/acme/app/pulls/:number',
    ({ params, request }) => {
      if (request.headers.get('accept') !== 'application/vnd.github.v3.diff') {
        return HttpResponse.json({ message: 'Not a diff' }, { status: 415 })
      }

      return params.number === '7'
        ? HttpResponse.text(PULL_REQUEST_DIFF)
        : HttpResponse.json({ message: 'Not Found' }, { status: 404 })
    }
  )
)

const pullRequests = () => {
  return githubPullRequests(testOctokit(GITHUB_TOKEN))
}

describe('the pull request of a worker', () => {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })

    return () => {
      network.close()
    }
  })

  it('reads an open pull request with its checks, their counts by state and its files', async () => {
    await expect(
      pullRequests().read('https://github.com/acme/app/pull/7')
    ).resolves.toStrictEqual({
      key: '#7',
      title: 'Fix the login',
      url: 'https://github.com/acme/app/pull/7',
      description: 'The button logs in now.',
      state: 'open',
      author: { name: 'octocat', avatarUrl: 'https://avatars/octocat' },
      assignees: [{ name: 'octocat', avatarUrl: 'https://avatars/octocat' }],
      labels: [{ name: 'bug', color: '#d73a4a' }],
      reviewers: [
        {
          name: 'hubot',
          avatarUrl: 'https://avatars/hubot',
          state: 'changes-requested'
        },
        {
          name: 'monalisa',
          avatarUrl: 'https://avatars/monalisa',
          state: 'requested'
        },
        {
          name: 'Frontend',
          avatarUrl: 'https://avatars/t/frontend',
          state: 'requested'
        }
      ],
      base: 'main',
      head: 'fix-login',
      headCommit: HEAD,
      commitCount: 3,
      commentCount: 2,
      updatedAt: '2026-11-27T15:00:00Z',
      mergeQueueEntry: undefined,
      mergeStatus: 'blocked',
      additions: 12,
      deletions: 3,
      checks: [
        {
          name: 'deploy/preview',
          state: 'success',
          url: 'https://preview.example/7',
          description: 'Preview ready'
        },
        { name: 'Lint', state: 'success', url: jobUrl('lint', 1) },
        { name: 'Test', state: 'pending', url: jobUrl('test', 0) }
      ],
      checkCounts: CHECK_COUNTS,
      files: [
        {
          path: 'src/login.ts',
          status: 'modified',
          additions: 10,
          deletions: 3
        },
        {
          path: 'src/login.test.ts',
          status: 'added',
          additions: 2,
          deletions: 0
        }
      ],
      fileCount: 2,
      merge: undefined,
      closedAt: undefined
    })
  })

  it('counts every check run by state even when its token cannot read the Actions jobs', async () => {
    fakeActions.isRefused = true
    onTestFinished(() => {
      fakeActions.isRefused = false
    })

    const pullRequest = await pullRequests().read(
      'https://github.com/acme/app/pull/7'
    )

    expect([
      pullRequest?.checks.map(({ name }) => {
        return name
      }),
      pullRequest?.checkCounts
    ]).toStrictEqual([['deploy/preview'], CHECK_COUNTS])
  })

  it('counts the check runs and statuses still running outside the Actions jobs it lists', async () => {
    const pullRequest = await pullRequests().read(
      'https://github.com/acme/app/pull/12'
    )

    expect([
      pullRequest?.checks.map(({ state }) => {
        return state
      }),
      pullRequest?.checkCounts
    ]).toStrictEqual([
      ['success'],
      {
        pending: 5,
        success: 3,
        failure: 0,
        cancelled: 0,
        skipped: 0,
        neutral: 0
      }
    ])
  })

  it('reads the entry of a pull request in the merge queue: since when, its place and its state', async () => {
    const pullRequest = await pullRequests().read(
      'https://github.com/acme/app/pull/11'
    )

    expect([pullRequest?.state, pullRequest?.mergeQueueEntry]).toStrictEqual([
      'open',
      { enqueuedAt: ENQUEUED_AT, position: 2, state: 'awaiting-checks' }
    ])
  })

  it('reads a draft as a draft, with no merge status', async () => {
    const pullRequest = await pullRequests().read(
      'https://github.com/acme/app/pull/8'
    )

    expect([pullRequest?.state, pullRequest?.mergeStatus]).toStrictEqual([
      'draft',
      undefined
    ])
  })

  it('reads the merge of a merged pull request: when, by whom, and its commit', async () => {
    const pullRequest = await pullRequests().read(
      'https://github.com/acme/app/pull/9'
    )

    expect([
      pullRequest?.state,
      pullRequest?.mergeStatus,
      pullRequest?.merge
    ]).toStrictEqual([
      'merged',
      undefined,
      {
        mergedAt: '2026-11-27T15:59:42Z',
        mergedBy: { name: 'hubot', avatarUrl: 'https://avatars/hubot' },
        commit: MERGE_COMMIT
      }
    ])
  })

  it('reads a closed pull request with when it closed, and no merge', async () => {
    const pullRequest = await pullRequests().read(
      'https://github.com/acme/app/pull/10'
    )

    expect([
      pullRequest?.state,
      pullRequest?.closedAt,
      pullRequest?.merge,
      pullRequest?.checks,
      pullRequest?.checkCounts
    ]).toStrictEqual([
      'closed',
      '2026-11-26T10:00:00Z',
      undefined,
      [],
      {
        pending: 0,
        success: 0,
        failure: 0,
        cancelled: 0,
        skipped: 0,
        neutral: 0
      }
    ])
  })

  it('answers no pull request for a number GitHub does not know, or a link to another host', async () => {
    const source = pullRequests()

    await expect(
      source.read('https://github.com/acme/app/pull/404')
    ).resolves.toBeNull()
    await expect(
      source.read('https://gitlab.com/acme/app/-/merge_requests/7')
    ).resolves.toBeNull()
  })

  it('reads the diff of a pull request, and no diff for one GitHub does not know', async () => {
    const source = pullRequests()

    await expect(
      source.diff('https://github.com/acme/app/pull/7')
    ).resolves.toBe(PULL_REQUEST_DIFF)
    await expect(
      source.diff('https://github.com/acme/app/pull/404')
    ).resolves.toBeNull()
  })
})
