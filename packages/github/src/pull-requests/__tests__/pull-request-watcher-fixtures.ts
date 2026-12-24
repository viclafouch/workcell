import type { JsonBodyType } from 'msw'
import { http, HttpResponse } from 'msw/http'
import { setupServer } from 'msw/node'
import { beforeAll, beforeEach } from 'vitest'
import { z } from 'zod'
import type { StatusState } from '@octokit/graphql-schema'
import type {
  RecordInterventionParams,
  ThreadLine,
  UpdateWorkerParams,
  WakeWorkerParams,
  WorkerFinish
} from '@workcell/core'
import {
  notFoundError,
  refuseInvalidQuery,
  testOctokit
} from '#/api/__tests__/test-octokit.ts'
import { createGithubApi } from '#/api/github-api.ts'
import type {
  Author,
  StatusContext,
  WatchedPullRequest
} from '#/api/watch-query.ts'
import { createPullRequestWatcher } from '#/pull-requests/pull-request-watcher.ts'
import type { ReviewGate } from '#/pull-requests/red-checks.ts'
import type { WatchedWorker } from '#/pull-requests/watched-worker.ts'

export const GITHUB_TOKEN = 'github_pat_watch_test_token'

const GITHUB_API = 'https://api.github.com'

const DEFAULT_PAGE_SIZE = 30

export const VIEWER = 'host-developer'

export const REPOSITORY = 'acme/app'

export const WORKER = {
  threadId: 'thread-1',
  name: 'Alpha',
  repository: REPOSITORY,
  subject: 'TASK-1',
  branch: 'task-1-login'
}

const REVIEW_GATE: ReviewGate = {
  context: 'Review gate',
  waitingDescriptions: [
    'Waiting for code-owner approval',
    'Waiting for an approval'
  ]
}

export const EVERY_MERGE_METHOD = {
  mergeCommitAllowed: true,
  squashMergeAllowed: true,
  rebaseMergeAllowed: true
}

export const PULL_REQUEST_URL = 'https://github.com/acme/app/pull/42'

export const EARLIER = '2026-11-20T09:00:00Z'

export const LATER = '2026-11-20T11:00:00Z'

export function lastCommitAt(committedDate: string) {
  return { nodes: [{ commit: { committedDate, status: null } }] }
}

export const COLLEAGUE: Author = { __typename: 'User', login: 'colleague' }

export const AI_REVIEW_BOT: Author = { __typename: 'Bot', login: 'review-bot' }

export const ACTIONS_BOT: Author = {
  __typename: 'Bot',
  login: 'github-actions'
}

type FakePullRequest = {
  repository: string
  branch: string
  pullRequest: WatchedPullRequest
}

type FakeJob = { name: string; conclusion: string | null; html_url: string }

type FakeWorkflowRun = {
  id: number
  workflow_id: number
  event: string
  head_sha: string
  conclusion: string | null
  jobs: FakeJob[]
}

type MergeAnswer = {
  status: number
  body: JsonBodyType
  headers?: Record<string, string>
}

type SentMerge = { number: number; body: unknown }

type GithubFake = {
  pullRequests: FakePullRequest[]
  mergeRequests: SentMerge[]
  mergeAnswer: MergeAnswer
  mergeResults: Record<string, MergeAnswer>
  mergeResultReads: string[]
  workflowRuns: FakeWorkflowRun[]
  requests: number
  actionsReads: string[]
  actionsRefused: boolean
  missingRepositories: string[]
  branchProtectionHidden: boolean
}

export const MERGE_UUID = 'merge-request-1'

export function pendingMerge(uuid = MERGE_UUID): MergeAnswer {
  return {
    status: 202,
    body: {
      status: 'pending',
      details: {
        message: 'The merge is pending.',
        uuid,
        merge_method: 'squash',
        merge_action: 'default',
        expected_head_sha: 'head-1'
      }
    }
  }
}

export const githubFake: GithubFake = {
  pullRequests: [],
  mergeRequests: [],
  mergeAnswer: pendingMerge(),
  mergeResults: {},
  mergeResultReads: [],
  workflowRuns: [],
  requests: 0,
  actionsReads: [],
  actionsRefused: false,
  missingRepositories: [],
  branchProtectionHidden: false
}

const variablesSchema = z.record(z.string(), z.union([z.string(), z.number()]))

export function openPullRequest(
  changes: Partial<WatchedPullRequest> = {}
): WatchedPullRequest {
  return {
    number: 42,
    url: PULL_REQUEST_URL,
    merged: false,
    closed: false,
    mergeable: 'MERGEABLE',
    headRefOid: 'head-1',
    updatedAt: '2026-11-20T09:00:00Z',
    mergeCommit: null,
    statusCheckRollup: rollup('SUCCESS'),
    commits: { nodes: [] },
    history: { nodes: [] },
    mergedBy: null,
    mergedAt: null,
    reviewThreads: { nodes: [] },
    comments: { nodes: [] },
    reviews: { nodes: [] },
    timelineItems: { nodes: [] },
    isDraft: false,
    mergeStateStatus: 'CLEAN',
    isInMergeQueue: false,
    isMergeQueueEnabled: false,
    reviewDecision: null,
    reviewRequests: { nodes: [] },
    baseRepository: {
      viewerDefaultMergeMethod: 'SQUASH',
      ...EVERY_MERGE_METHOD
    },
    baseRef: null,
    ...changes
  }
}

export function status(
  context: string,
  state: StatusState,
  changes: Partial<StatusContext> = {}
): StatusContext {
  return {
    id: `status-${context}`,
    context,
    state,
    description: null,
    targetUrl: `https://checks.example.com/${context}`,
    ...changes
  }
}

export const SUCCEEDED_CHECK_RUNS = 5

export function rollup(
  state: StatusState,
  failedCheckRuns = 0,
  succeededCheckRuns = SUCCEEDED_CHECK_RUNS
): WatchedPullRequest['statusCheckRollup'] {
  return {
    state,
    contexts: {
      checkRunCountsByState: [
        { state: 'CANCELLED', count: 2 },
        { state: 'FAILURE', count: failedCheckRuns },
        { state: 'SUCCESS', count: succeededCheckRuns }
      ]
    }
  }
}

export function checks(state: StatusState, ...contexts: StatusContext[]) {
  return {
    statusCheckRollup: rollup(state),
    commits: {
      nodes: [{ commit: { committedDate: EARLIER, status: { contexts } } }]
    }
  }
}

type FakeRun = {
  workflow: string
  event?: string
  conclusion: string | null
  jobs?: { name: string; conclusion: string | null }[]
}

export function workflowRuns(...runs: FakeRun[]): FakeWorkflowRun[] {
  const workflows = [
    ...new Set(
      runs.map(({ workflow }) => {
        return workflow
      })
    )
  ]

  return runs.map(
    ({ workflow, event = 'pull_request', conclusion, jobs = [] }, index) => {
      const id = index + 1

      return {
        id,
        workflow_id: workflows.indexOf(workflow) + 1,
        event,
        head_sha: 'head-1',
        conclusion,
        jobs: jobs.map((job) => {
          return {
            ...job,
            html_url: `https://github.com/acme/app/actions/runs/${id}/job/${encodeURIComponent(job.name)}`
          }
        })
      }
    }
  )
}

function actionsRead(request: Request) {
  const { pathname, search } = new URL(request.url)
  githubFake.actionsReads.push(`${pathname}${search}`)

  return request.headers.get('authorization') === `token ${GITHUB_TOKEN}` &&
    !githubFake.actionsRefused
    ? undefined
    : HttpResponse.json(
        { message: 'Resource not accessible by personal access token' },
        { status: 403 }
      )
}

function hideBranchProtection(
  data: Record<string, unknown>,
  indexes: readonly number[]
) {
  return indexes.flatMap((index) => {
    const baseRef = z
      .object({
        pullRequest: z.looseObject({ baseRef: z.looseObject({}).nullable() })
      })
      .safeParse(data[`pr${index}`]).data?.pullRequest.baseRef

    if (baseRef === null || baseRef === undefined) {
      return []
    }

    baseRef.branchProtectionRule = null

    return [
      {
        type: 'FORBIDDEN',
        path: [`pr${index}`, 'pullRequest', 'baseRef', 'branchProtectionRule'],
        message: 'Resource not accessible by personal access token'
      }
    ]
  })
}

function selectionOf(
  variables: z.infer<typeof variablesSchema>,
  index: number
) {
  const repository = `${variables[`owner${index}`]}/${variables[`name${index}`]}`
  const branch = variables[`branch${index}`]
  const number = variables[`number${index}`]
  const fake = githubFake.pullRequests.find(
    ({
      repository: candidateRepository,
      branch: candidateBranch,
      pullRequest
    }) => {
      const isClosedUnmerged = pullRequest.closed && !pullRequest.merged

      return (
        candidateRepository === repository &&
        (branch === undefined
          ? pullRequest.number === number
          : candidateBranch === branch && !isClosedUnmerged)
      )
    }
  )

  if (number === undefined) {
    return {
      pullRequests: {
        nodes:
          fake === undefined
            ? []
            : [{ number: fake.pullRequest.number, url: fake.pullRequest.url }]
      }
    }
  }

  return { pullRequest: fake?.pullRequest ?? null }
}

function watchAnswer(variables: z.infer<typeof variablesSchema>) {
  const count = Object.keys(variables).filter((key) => {
    return key.startsWith('owner')
  }).length
  const indexes = Array.from({ length: count }, (_, index) => {
    return index
  })
  const isMissing = (index: number) => {
    return githubFake.missingRepositories.includes(
      `${variables[`owner${index}`]}/${variables[`name${index}`]}`
    )
  }
  const data = Object.fromEntries(
    indexes.map((index) => {
      return [
        `pr${index}`,
        isMissing(index) ? null : selectionOf(variables, index)
      ]
    })
  )
  const errors = [
    ...indexes.filter(isMissing).map((index) => {
      return notFoundError([`pr${index}`], 'Could not resolve to a Repository.')
    }),
    ...(githubFake.branchProtectionHidden
      ? hideBranchProtection(data, indexes)
      : [])
  ]

  return HttpResponse.json({
    data: { viewer: { login: VIEWER }, ...data },
    ...(errors.length === 0 ? {} : { errors })
  })
}

const network = setupServer(
  http.put(
    `${GITHUB_API}/repos/acme/app/pulls/:number/merge-async`,
    async ({ request, params }) => {
      if (request.headers.get('authorization') !== `token ${GITHUB_TOKEN}`) {
        return HttpResponse.json(
          { message: 'Bad credentials' },
          { status: 401 }
        )
      }

      githubFake.mergeRequests.push({
        number: Number(params.number),
        body: await request.json()
      })
      const { status: answerStatus, body, headers } = githubFake.mergeAnswer

      return HttpResponse.json(body, { status: answerStatus, headers })
    }
  ),
  http.get(
    `${GITHUB_API}/repos/acme/app/pulls/:number/merge-async/:uuid`,
    ({ params }) => {
      const uuid = String(params.uuid)
      githubFake.mergeResultReads.push(uuid)
      const result = githubFake.mergeResults[uuid]

      return result === undefined
        ? HttpResponse.json({ message: 'Not Found' }, { status: 404 })
        : HttpResponse.json(result.body, { status: result.status })
    }
  ),
  http.get(`${GITHUB_API}/repos/acme/app/actions/runs`, ({ request }) => {
    const headSha = new URL(request.url).searchParams.get('head_sha')

    const runs = githubFake.workflowRuns
      .filter(({ head_sha }) => {
        return head_sha === headSha
      })
      .map(({ jobs, ...run }) => {
        return run
      })

    return (
      actionsRead(request) ??
      HttpResponse.json({ total_count: runs.length, workflow_runs: runs })
    )
  }),
  http.get(
    `${GITHUB_API}/repos/acme/app/actions/runs/:runId/jobs`,
    ({ request, params }) => {
      const run = githubFake.workflowRuns.find(({ id }) => {
        return String(id) === params.runId
      })

      const { searchParams } = new URL(request.url)
      const perPage = Number(searchParams.get('per_page') ?? DEFAULT_PAGE_SIZE)
      const page = Number(searchParams.get('page') ?? 1)
      const jobs = run?.jobs ?? []
      const nextPage = new URL(request.url)
      nextPage.searchParams.set('page', String(page + 1))

      return (
        actionsRead(request) ??
        HttpResponse.json(
          {
            total_count: jobs.length,
            jobs: jobs.slice((page - 1) * perPage, page * perPage)
          },
          page * perPage < jobs.length
            ? { headers: { link: `<${nextPage.href}>; rel="next"` } }
            : {}
        )
      )
    }
  ),
  http.post(`${GITHUB_API}/graphql`, async ({ request }) => {
    githubFake.requests += 1

    if (request.headers.get('authorization') !== `token ${GITHUB_TOKEN}`) {
      return HttpResponse.json({ message: 'Bad credentials' }, { status: 401 })
    }

    const { query, variables } = z
      .object({ query: z.string(), variables: variablesSchema })
      .parse(await request.json())
    return refuseInvalidQuery(query) ?? watchAnswer(variables)
  })
)

type OpenWatcherParams = {
  liveWorkers?: readonly WatchedWorker[]
  finishWorker?: (finish: WorkerFinish) => Promise<boolean>
  refusedUpdates?: number
  maxRedRounds?: number
  mergeAfterAGo?: readonly string[]
  withChat?: boolean
  onEvents?: boolean
}

export function openWatcher({
  liveWorkers = [WORKER],
  finishWorker = async () => {
    return true
  },
  refusedUpdates = 0,
  maxRedRounds,
  mergeAfterAGo,
  withChat = true,
  onEvents = false
}: OpenWatcherParams = {}) {
  let updatesToRefuse = refusedUpdates
  const workers = [...liveWorkers]
  const updates: UpdateWorkerParams[] = []
  const revisions: unknown[] = []
  const wakes: WakeWorkerParams[] = []
  const posts: ThreadLine[] = []
  const finishes: WorkerFinish[] = []
  const interventions: RecordInterventionParams[] = []
  const lines: string[] = []
  const record = (
    { error, ...details }: Record<string, unknown>,
    message: string
  ) => {
    const reason = Error.isError(error) ? ` ${error.message}` : ''
    lines.push(`${message} ${JSON.stringify(details)}${reason}`)
  }
  const watcher = createPullRequestWatcher({
    github: createGithubApi(testOctokit(GITHUB_TOKEN)),
    liveWorkers: () => {
      return workers
    },
    updateWorker: async (update) => {
      if (updatesToRefuse > 0) {
        updatesToRefuse -= 1

        throw new Error('The store is down.')
      }

      const { pullRequestRevision } = update.metadata

      if (pullRequestRevision === undefined) {
        updates.push(update)
      } else {
        revisions.push(pullRequestRevision)
      }

      const index = workers.findIndex(({ threadId }) => {
        return threadId === update.threadId
      })
      const worker = workers[index]

      if (worker !== undefined) {
        workers[index] = { ...worker, ...update.metadata }
      }
    },
    wakeWorker: async (wake) => {
      wakes.push(wake)
    },
    postLine: withChat
      ? async (line) => {
          posts.push(line)
        }
      : undefined,
    finishWorker: async (finish) => {
      finishes.push(finish)

      return finishWorker(finish)
    },
    recordIntervention: async (intervention) => {
      interventions.push(intervention)
    },
    reviewGate: REVIEW_GATE,
    personChecks: ['Validate risk'],
    maxRedRounds,
    mergeAfterAGo,
    ...(!onEvents && { pollIntervalMs: 60_000 }),
    logger: { info: record, error: record }
  })

  return {
    watcher,
    updates,
    revisions,
    wakes,
    posts,
    finishes,
    interventions,
    lines
  }
}

export function serveGithubPerTest() {
  beforeAll(() => {
    network.listen({ onUnhandledFrame: 'error' })

    return () => {
      network.close()
    }
  })

  beforeEach(() => {
    githubFake.pullRequests = []
    githubFake.mergeRequests = []
    githubFake.mergeAnswer = pendingMerge()
    githubFake.mergeResults = {}
    githubFake.mergeResultReads = []
    githubFake.workflowRuns = []
    githubFake.actionsReads = []
    githubFake.actionsRefused = false
    githubFake.missingRepositories = []
    githubFake.branchProtectionHidden = false
    githubFake.requests = 0
  })
}

export async function pollTwice(watcher: { pollOnce: () => Promise<void> }) {
  await watcher.pollOnce()
  await watcher.pollOnce()
}

export function inputIdsAndDeliveries(wakes: WakeWorkerParams[]) {
  return wakes.map(({ inputId, delivery }) => {
    return [inputId, delivery]
  })
}

export function failACheckThatAPersonClears() {
  githubFake.pullRequests = [
    {
      repository: REPOSITORY,
      branch: WORKER.branch,
      pullRequest: openPullRequest({
        ...checks('FAILURE'),
        statusCheckRollup: rollup('FAILURE', 1)
      })
    }
  ]
  githubFake.workflowRuns = workflowRuns({
    workflow: 'risk',
    conclusion: 'failure',
    jobs: [{ name: 'Validate risk', conclusion: 'failure' }]
  })
}
