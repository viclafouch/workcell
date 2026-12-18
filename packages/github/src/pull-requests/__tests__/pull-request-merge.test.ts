import { describe, expect, it } from 'vitest'
import type { PullRequestAllowedMergeMethods } from '@octokit/graphql-schema'
import type { WatchedPullRequest } from '#/api/watch-query.ts'
import {
  checks,
  EVERY_MERGE_METHOD,
  githubFake,
  MERGE_UUID,
  openPullRequest,
  openWatcher,
  pendingMerge,
  pollTwice,
  PULL_REQUEST_URL,
  REPOSITORY,
  rollup,
  serveGithubPerTest,
  WORKER,
  workflowRuns
} from './pull-request-watcher-fixtures.ts'

function onTheBranch(changes: Parameters<typeof openPullRequest>[0] = {}) {
  return [
    {
      repository: REPOSITORY,
      branch: WORKER.branch,
      pullRequest: openPullRequest(changes)
    }
  ]
}

describe('the merge of a ready pull request', () => {
  serveGithubPerTest()

  it('asks GitHub once to merge a green, mergeable pull request on its head commit, and wakes no worker', async () => {
    githubFake.pullRequests = onTheBranch()
    const { watcher, wakes, posts } = openWatcher()

    await pollTwice(watcher)

    expect(githubFake.mergeRequests).toStrictEqual([
      { number: 42, body: { sha: 'head-1', merge_method: 'squash' } }
    ])
    expect(wakes).toStrictEqual([])
    expect(posts).toStrictEqual([])
  })

  it('lets GitHub pick the merge queue, with no merge method, when the base branch requires one', async () => {
    githubFake.pullRequests = onTheBranch({ isMergeQueueEnabled: true })
    const { watcher } = openWatcher()

    await pollTwice(watcher)

    expect(githubFake.mergeRequests).toStrictEqual([
      { number: 42, body: { sha: 'head-1' } }
    ])
  })

  it('posts once per head commit the people and teams whose approval a green pull request waits for, each as a link to its GitHub page that no chat reads as a mention, and records no command', async () => {
    githubFake.pullRequests = onTheBranch({
      reviewDecision: 'REVIEW_REQUIRED',
      reviewRequests: {
        nodes: [
          {
            requestedReviewer: {
              __typename: 'User',
              login: 'jane-doe',
              url: 'https://github.com/jane-doe'
            }
          },
          {
            requestedReviewer: {
              __typename: 'Team',
              combinedSlug: 'acme/front-end-guild',
              url: 'https://github.com/orgs/acme/teams/front-end-guild'
            }
          }
        ]
      }
    })
    const { watcher, updates, wakes, posts } = openWatcher()

    await pollTwice(watcher)

    expect(updates).toStrictEqual([
      { threadId: WORKER.threadId, metadata: { pullRequest: PULL_REQUEST_URL } }
    ])
    expect(wakes).toStrictEqual([])
    expect(posts).toStrictEqual([
      {
        threadId: WORKER.threadId,
        inputId: 'github:acme/app#42:approval-wait:head-1',
        line: `Checks green, waiting for the approval of [jane-doe](https://github.com/jane-doe), [acme/front-end-guild](https://github.com/orgs/acme/teams/front-end-guild): ${PULL_REQUEST_URL}`
      }
    ])
  })

  it('ends the task as blocked once GitHub refused its merge, with the refusal as its cause and a report that names its starter, once', async () => {
    githubFake.pullRequests = onTheBranch()
    githubFake.mergeAnswer = {
      status: 403,
      body: { message: 'Resource not accessible by personal access token' }
    }
    const { watcher, wakes, finishes } = openWatcher({
      liveWorkers: [{ ...WORKER, starterId: 'starter-1' }]
    })

    await pollTwice(watcher)
    await watcher.pollOnce()

    expect(wakes).toStrictEqual([])
    expect(githubFake.mergeRequests).toHaveLength(1)
    expect(finishes).toStrictEqual([
      {
        threadId: WORKER.threadId,
        report: `@starter-1 GitHub refused the merge of ${PULL_REQUEST_URL}: Resource not accessible by personal access token\nSubject: TASK-1`,
        outcome: {
          value: 'blocked',
          cause:
            'GitHub refused the merge: Resource not accessible by personal access token'
        }
      }
    ])
  })

  it('asks the merge again at the next poll when GitHub limits the rate of its requests, and ends nothing', async () => {
    githubFake.pullRequests = onTheBranch()
    githubFake.mergeAnswer = {
      status: 403,
      body: { message: 'You have exceeded a secondary rate limit.' },
      headers: { 'retry-after': '60' }
    }
    const { watcher, finishes } = openWatcher()

    await pollTwice(watcher)
    await watcher.pollOnce()

    expect(githubFake.mergeRequests).toHaveLength(2)
    expect(finishes).toStrictEqual([])
  })

  it('ends the task as blocked once the merge that GitHub accepted fails in the background', async () => {
    githubFake.pullRequests = onTheBranch()
    const { watcher, finishes } = openWatcher({
      liveWorkers: [{ ...WORKER, starterId: 'starter-1' }]
    })

    await pollTwice(watcher)
    githubFake.mergeResults[MERGE_UUID] = {
      status: 200,
      body: {
        status: 'failed',
        details: { message: 'Required status check "e2e" is expected.' }
      }
    }
    await pollTwice(watcher)

    expect(githubFake.mergeRequests).toHaveLength(1)
    expect(finishes).toMatchObject([
      {
        outcome: {
          value: 'blocked',
          cause:
            'GitHub refused the merge: Required status check "e2e" is expected.'
        }
      }
    ])
  })

  it('keeps one merge request across host restarts while the merge waits for the checks, and ends the task once merged, with no hand merge', async () => {
    githubFake.pullRequests = onTheBranch(checks('PENDING'))
    const waiting = openWatcher()
    await pollTwice(waiting.watcher)
    githubFake.pullRequests = onTheBranch()
    const requested = openWatcher({
      liveWorkers: [{ ...WORKER, pullRequest: PULL_REQUEST_URL }]
    })
    await pollTwice(requested.watcher)
    githubFake.mergeAnswer = {
      status: 409,
      body: pendingMerge().body
    }
    const restarted = openWatcher({
      liveWorkers: [
        {
          ...WORKER,
          pullRequest: PULL_REQUEST_URL,
          hostMerge: { head: 'head-1' }
        }
      ]
    })
    await pollTwice(restarted.watcher)
    githubFake.pullRequests = onTheBranch({
      merged: true,
      mergeCommit: { oid: 'merge-1' }
    })
    await pollTwice(restarted.watcher)

    expect(waiting.updates).toStrictEqual([
      { threadId: WORKER.threadId, metadata: { pullRequest: PULL_REQUEST_URL } }
    ])
    expect(restarted.updates).toContainEqual({
      threadId: WORKER.threadId,
      metadata: { hostMerge: { head: 'head-1', uuid: MERGE_UUID } }
    })
    expect(restarted.finishes).toMatchObject([
      { outcome: { value: 'success' } }
    ])
    expect(restarted.interventions).toStrictEqual([])
  })

  it('pings the starter once per ready head commit on a repository that waits for a go, and asks no merge and wakes no worker', async () => {
    githubFake.pullRequests = onTheBranch()
    const { watcher, wakes, posts } = openWatcher({
      mergeAfterAGo: [REPOSITORY],
      liveWorkers: [{ ...WORKER, starterId: 'starter-1' }]
    })

    await pollTwice(watcher)

    expect(githubFake.mergeRequests).toStrictEqual([])
    expect(wakes).toStrictEqual([])
    expect(posts).toStrictEqual([
      {
        threadId: WORKER.threadId,
        inputId: 'github:acme/app#42:ready:head-1',
        line: `@starter-1 Ready to merge, it waits for your go: ${PULL_REQUEST_URL}`
      }
    ])
  })

  it('asks GitHub again once the merge queue ejected the pull request on the same head commit', async () => {
    githubFake.pullRequests = onTheBranch()
    const { watcher } = openWatcher()
    await pollTwice(watcher)
    githubFake.pullRequests = onTheBranch({ isInMergeQueue: true })
    await pollTwice(watcher)
    githubFake.pullRequests = onTheBranch({
      timelineItems: {
        nodes: [
          { __typename: 'AddedToMergeQueueEvent', id: 'queued-1' },
          {
            __typename: 'RemovedFromMergeQueueEvent',
            id: 'ejected-1',
            reason: 'A required check failed.'
          }
        ]
      }
    })
    await pollTwice(watcher)

    expect(githubFake.mergeRequests).toHaveLength(2)
  })

  it('reads a pull request as ready when the only failed runs of its checks were run again green', async () => {
    githubFake.pullRequests = onTheBranch({
      ...checks('FAILURE'),
      statusCheckRollup: rollup('FAILURE', 2)
    })
    githubFake.workflowRuns = workflowRuns(
      {
        workflow: 'validate',
        conclusion: 'failure',
        jobs: [{ name: 'Code checks', conclusion: 'failure' }]
      },
      {
        workflow: 'validate',
        conclusion: 'success',
        jobs: [{ name: 'Code checks', conclusion: 'success' }]
      }
    )
    const { watcher } = openWatcher()

    await pollTwice(watcher)

    expect(githubFake.mergeRequests).toHaveLength(1)
  })

  it('asks no merge while GitHub reads the pull request as blocked or unstable', async () => {
    githubFake.pullRequests = onTheBranch({ mergeStateStatus: 'BLOCKED' })
    const blocked = openWatcher()
    await pollTwice(blocked.watcher)
    githubFake.pullRequests = onTheBranch({ mergeStateStatus: 'UNSTABLE' })
    const unstable = openWatcher()
    await pollTwice(unstable.watcher)

    expect(githubFake.mergeRequests).toStrictEqual([])
  })
})

type BaseRef = NonNullable<WatchedPullRequest['baseRef']>

type MergeMethodCase = {
  base: string
  baseRepository: WatchedPullRequest['baseRepository']
  baseRef?: Partial<BaseRef>
  method: string
}

const NO_SQUASH = {
  viewerDefaultMergeMethod: 'MERGE',
  mergeCommitAllowed: true,
  squashMergeAllowed: false,
  rebaseMergeAllowed: true
} as const

function pullRequestRule(
  allowedMergeMethods: PullRequestAllowedMergeMethods[]
): Partial<BaseRef> {
  return {
    rules: {
      nodes: [{ type: 'PULL_REQUEST', parameters: { allowedMergeMethods } }]
    }
  }
}

const MERGE_METHOD_CASES: MergeMethodCase[] = [
  {
    base: 'whose rules allow squash only, whatever the default of the viewer',
    baseRepository: {
      viewerDefaultMergeMethod: 'MERGE',
      ...EVERY_MERGE_METHOD
    },
    baseRef: pullRequestRule(['SQUASH']),
    method: 'squash'
  },
  {
    base: 'with a linear history rule',
    baseRepository: NO_SQUASH,
    baseRef: {
      rules: { nodes: [{ type: 'REQUIRED_LINEAR_HISTORY', parameters: null }] }
    },
    method: 'rebase'
  },
  {
    base: 'whose classic protection requires a linear history',
    baseRepository: NO_SQUASH,
    baseRef: { branchProtectionRule: { requiresLinearHistory: true } },
    method: 'rebase'
  },
  {
    base: 'whose classic protection requires a linear history of every viewer',
    baseRepository: NO_SQUASH,
    baseRef: { refUpdateRule: { requiresLinearHistory: true } },
    method: 'rebase'
  },
  {
    base: 'whose repository settings turn off the default of the viewer',
    baseRepository: {
      viewerDefaultMergeMethod: 'SQUASH',
      mergeCommitAllowed: false,
      squashMergeAllowed: false,
      rebaseMergeAllowed: true
    },
    method: 'rebase'
  },
  {
    base: 'whose rules allow the default of the viewer',
    baseRepository: {
      viewerDefaultMergeMethod: 'REBASE',
      ...EVERY_MERGE_METHOD
    },
    baseRef: pullRequestRule(['SQUASH', 'REBASE']),
    method: 'rebase'
  },
  {
    base: 'whose rules allow no method the repository settings allow, so GitHub refuses the default of the viewer',
    baseRepository: {
      viewerDefaultMergeMethod: 'MERGE',
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: false
    },
    baseRef: pullRequestRule(['REBASE']),
    method: 'merge'
  }
]

describe('the merge method of a ready pull request', () => {
  serveGithubPerTest()

  it.each(MERGE_METHOD_CASES)(
    'asks for the $method method on a branch $base',
    async ({ baseRepository, baseRef, method }) => {
      githubFake.pullRequests = onTheBranch({
        baseRepository,
        baseRef: {
          rules: null,
          branchProtectionRule: null,
          refUpdateRule: null,
          ...baseRef
        }
      })
      const { watcher } = openWatcher()

      await pollTwice(watcher)

      expect(githubFake.mergeRequests).toStrictEqual([
        { number: 42, body: { sha: 'head-1', merge_method: method } }
      ])
    }
  )
})
