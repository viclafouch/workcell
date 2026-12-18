import { describe, expect, it } from 'vitest'
import type { StatusContext, WatchedPullRequest } from '#/api/watch-query.ts'
import type { PullRequestLines } from '#/prompts/github.ts'
import type { HostMerge } from '#/pull-requests/merge-metadata.ts'
import { pullRequestEvents } from '#/pull-requests/pull-request-events.ts'
import type { ReviewGate } from '#/pull-requests/red-checks.ts'

const REPOSITORY = 'acme/app'

const PULL_REQUEST_URL = 'https://github.com/acme/app/pull/42'

const REVIEW_GATE: ReviewGate = {
  context: 'Owner review',
  waitingDescriptions: ['Waiting for an owner']
}

const PROJECT_LINES: PullRequestLines = {
  merged: ({ pullRequestUrl, subject }) => {
    return `shipped ${pullRequestUrl} for https://tasks.example.com/${subject}`
  },
  readyForAGo: ({ pullRequestUrl, starterId }) => {
    return `go ${starterId} ${pullRequestUrl}`
  },
  personCheck: ({ check }) => {
    return `cleared by a person: ${check}`
  },
  redRoundCap: ({ rounds }) => {
    return `red ${rounds} times`
  },
  mergeQueueEntry: (pullRequestUrl) => {
    return `queued ${pullRequestUrl}`
  },
  closed: ({ pullRequestUrl }) => {
    return `dropped ${pullRequestUrl}`
  },
  mergeRefused: ({ cause }) => {
    return `refused: ${cause}`
  },
  approvalWait: ({ reviewers }) => {
    return `waiting on ${reviewers.join(', ')}`
  }
}

function pullRequestWith(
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
    statusCheckRollup: {
      state: 'SUCCESS',
      contexts: { checkRunCountsByState: [] }
    },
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
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true
    },
    baseRef: null,
    ...changes
  }
}

const MERGED = pullRequestWith({
  merged: true,
  mergeCommit: { oid: 'merge-1' }
})

const QUEUED = pullRequestWith({
  timelineItems: {
    nodes: [{ __typename: 'AddedToMergeQueueEvent', id: 'queued-1' }]
  }
})

const WAITING_ON_AN_OWNER = pullRequestWith({
  statusCheckRollup: {
    state: 'PENDING',
    contexts: { checkRunCountsByState: [] }
  },
  commits: {
    nodes: [
      {
        commit: {
          committedDate: '2026-11-20T09:00:00Z',
          status: {
            contexts: [
              {
                id: 'status-owner-review',
                context: 'Owner review',
                state: 'PENDING',
                description: 'Waiting for an owner of @acme/devops.',
                targetUrl: null
              }
            ]
          }
        }
      }
    ]
  }
})

function actionsOf(
  pullRequest: WatchedPullRequest,
  lines?: PullRequestLines,
  isAfterAGo?: boolean
) {
  return pullRequestEvents({
    repository: REPOSITORY,
    pullRequest,
    viewerLogin: 'host-developer',
    subject: 'TASK-7',
    lines,
    isAfterAGo,
    starterId: 'starter-1',
    hostMerge: { head: 'head-1' }
  }).map(({ action }) => {
    return action
  })
}

function reviewGateEventsOf(reviewGate?: ReviewGate) {
  return pullRequestEvents({
    repository: REPOSITORY,
    pullRequest: WAITING_ON_AN_OWNER,
    viewerLogin: 'host-developer',
    reviewGate
  }).map(({ kind, action }) => {
    return { kind, action }
  })
}

function redStatus(context: string): StatusContext {
  return {
    id: `status-${context}`,
    context,
    state: 'FAILURE',
    description: null,
    targetUrl: `https://checks.example.com/${context}`
  }
}

const RED_CHECKS = pullRequestWith({
  statusCheckRollup: {
    state: 'FAILURE',
    contexts: { checkRunCountsByState: [{ state: 'FAILURE', count: 2 }] }
  },
  commits: {
    nodes: [
      {
        commit: {
          committedDate: '2026-11-20T09:00:00Z',
          status: {
            contexts: [redStatus('code/scan'), redStatus('Risk score')]
          }
        }
      }
    ]
  }
})

const FAILED_JOBS = [
  {
    name: 'unit tests',
    url: 'https://github.com/acme/app/actions/runs/7/job/70'
  },
  {
    name: 'Validate risk',
    url: 'https://github.com/acme/app/actions/runs/8/job/80'
  }
]

function redCheckEventsOf(personChecks: readonly string[]) {
  return pullRequestEvents({
    repository: REPOSITORY,
    pullRequest: RED_CHECKS,
    viewerLogin: 'host-developer',
    failedJobs: FAILED_JOBS,
    personChecks
  }).map(({ kind, inputId, action }) => {
    return { kind, inputId, action }
  })
}

const RISK_LINES = [
  {
    kind: 'person-check',
    inputId: 'github:acme/app#42:person-check:head-1:Risk score',
    action: {
      type: 'post',
      line: `Risk score failed on ${PULL_REQUEST_URL}, a person clears it: https://checks.example.com/Risk score`
    }
  },
  {
    kind: 'person-check',
    inputId: 'github:acme/app#42:person-check:head-1:Validate risk',
    action: {
      type: 'post',
      line: `Validate risk failed on ${PULL_REQUEST_URL}, a person clears it: https://github.com/acme/app/actions/runs/8/job/80`
    }
  }
]

describe('the events of a pull request', () => {
  it('counts a red rerun on the same commit as a new red round, up to its cap', () => {
    const firstRound =
      'head-1:https://checks.example.com/code/scan,https://checks.example.com/Risk score,https://github.com/acme/app/actions/runs/7/job/70,https://github.com/acme/app/actions/runs/8/job/80'
    const rerun = pullRequestEvents({
      repository: REPOSITORY,
      pullRequest: RED_CHECKS,
      viewerLogin: 'host-developer',
      failedJobs: [
        {
          name: 'unit tests',
          url: 'https://github.com/acme/app/actions/runs/7/job/71'
        }
      ],
      redRounds: { max: 1, recorded: [firstRound] }
    })

    expect(
      rerun.map(({ kind }) => {
        return kind
      })
    ).toStrictEqual(['red-round-cap'])
  })

  it('wakes the worker once its checks stop running, not at each check that fails', () => {
    const stillRunning = pullRequestEvents({
      repository: REPOSITORY,
      pullRequest: {
        ...RED_CHECKS,
        statusCheckRollup: {
          state: 'FAILURE',
          contexts: {
            checkRunCountsByState: [
              { state: 'FAILURE', count: 2 },
              { state: 'IN_PROGRESS', count: 3 }
            ]
          }
        }
      },
      viewerLogin: 'host-developer',
      failedJobs: FAILED_JOBS
    })

    expect(
      stillRunning.filter(({ kind }) => {
        return kind === 'red-check'
      })
    ).toStrictEqual([])
    expect(
      redCheckEventsOf([]).filter(({ kind }) => {
        return kind === 'red-check'
      })
    ).toHaveLength(1)
  })

  it('posts a line for each failed check that a person clears, and wakes the worker on the others only', () => {
    expect(redCheckEventsOf(['Risk score', 'Validate risk'])).toStrictEqual([
      {
        kind: 'red-check',
        inputId:
          'github:acme/app#42:red-check:head-1:https://checks.example.com/code/scan,https://github.com/acme/app/actions/runs/7/job/70',
        action: {
          type: 'wake',
          delivery: 'steer',
          message: `2 checks failed on head-1.\n\nThe pull request watcher sends this, not a person. The checks of the pull request ${PULL_REQUEST_URL} failed on head-1, and none of them still runs. The status "code/scan" failed: https://checks.example.com/code/scan. The job "unit tests" failed: https://github.com/acme/app/actions/runs/7/job/70. Read the log of a failed job with \`gh run view --job JOB_ID --log-failed\`, where JOB_ID ends its link. Push a fix, or ask with the question tool when you cannot fix it. Then end your turn.`
        }
      },
      ...RISK_LINES
    ])
    expect(
      redCheckEventsOf([
        'code/scan',
        'Risk score',
        'unit tests',
        'Validate risk'
      ])
    ).toStrictEqual([
      {
        kind: 'person-check',
        inputId: 'github:acme/app#42:person-check:head-1:code/scan',
        action: {
          type: 'post',
          line: `code/scan failed on ${PULL_REQUEST_URL}, a person clears it: https://checks.example.com/code/scan`
        }
      },
      RISK_LINES[0],
      {
        kind: 'person-check',
        inputId: 'github:acme/app#42:person-check:head-1:unit tests',
        action: {
          type: 'post',
          line: `unit tests failed on ${PULL_REQUEST_URL}, a person clears it: https://github.com/acme/app/actions/runs/7/job/70`
        }
      },
      RISK_LINES[1]
    ])
  })

  it('names only the pull request in the merged report of a task with no subject', () => {
    const events = pullRequestEvents({
      repository: REPOSITORY,
      pullRequest: MERGED,
      viewerLogin: 'host-developer',
      hostMerge: { head: 'head-1' }
    })

    expect(events).toStrictEqual([
      {
        kind: 'merged',
        inputId: 'github:acme/app#42:merged:merge-1',
        action: {
          type: 'finish',
          report: `Merged: ${PULL_REQUEST_URL}`,
          outcome: { value: 'success' }
        }
      }
    ])
  })

  it('writes the lines and the merged report of the project, the go line on a repository that waits for one', () => {
    expect([
      ...actionsOf(QUEUED, PROJECT_LINES, true),
      ...actionsOf(MERGED, PROJECT_LINES)
    ]).toStrictEqual([
      { type: 'post', line: `go starter-1 ${PULL_REQUEST_URL}` },
      { type: 'post', line: `queued ${PULL_REQUEST_URL}` },
      {
        type: 'finish',
        report: `shipped ${PULL_REQUEST_URL} for https://tasks.example.com/TASK-7`,
        outcome: { value: 'success' }
      }
    ])
  })

  it('wakes the worker on the review gate of the project only', () => {
    expect(reviewGateEventsOf()).toStrictEqual([])
    expect(reviewGateEventsOf(REVIEW_GATE)).toStrictEqual([
      {
        kind: 'review-gate',
        action: {
          type: 'wake',
          delivery: 'followUp',
          message: `The Owner review of the pull request ${PULL_REQUEST_URL} waits: Waiting for an owner of @acme/devops. No change in the code moves it. Say in one line which owner it waits for. Then end your turn.`
        }
      }
    ])
  })
})

const WORKER_COMMIT = {
  commit: {
    oid: 'worker-1',
    url: 'https://github.com/acme/app/commit/worker-1',
    messageHeadline: 'Fix the login',
    message: 'Fix the login\n\nCo-Authored-By: Alpha <bots@example.com>',
    committedDate: '2026-11-20T09:00:00Z',
    author: { name: 'Host Developer', user: { login: 'host-developer' } }
  }
}

const PERSON_COMMIT = {
  commit: {
    oid: 'person-1',
    url: 'https://github.com/acme/app/commit/person-1',
    messageHeadline: 'Tweak the copy',
    message: 'Tweak the copy',
    committedDate: '2026-11-20T10:00:00Z',
    author: { name: 'Host Developer', user: { login: 'host-developer' } }
  }
}

function interventionsOf(
  pullRequest: WatchedPullRequest,
  hostMerge?: HostMerge
) {
  return pullRequestEvents({
    repository: REPOSITORY,
    pullRequest,
    viewerLogin: 'host-developer',
    workerName: 'Alpha',
    hostMerge
  }).flatMap(({ action }) => {
    return 'intervention' in action && action.intervention !== undefined
      ? [action.intervention]
      : []
  })
}

describe('the interventions of a person in a pull request', () => {
  it('records each commit with no co-author trailer of its worker, keyed by its sha, at its commit time', () => {
    const pullRequest = pullRequestWith({
      history: { nodes: [WORKER_COMMIT, PERSON_COMMIT] }
    })

    expect(interventionsOf(pullRequest)).toStrictEqual([
      {
        id: 'commit:person-1',
        kind: 'commit',
        person: { name: 'host-developer' },
        by: 'host-developer',
        at: Temporal.Instant.from('2026-11-20T10:00:00Z').epochMilliseconds,
        cause: 'Tweak the copy: https://github.com/acme/app/commit/person-1'
      }
    ])
  })

  it('ends the task at the merge time of its pull request, however late the host reads it', () => {
    const [end] = pullRequestEvents({
      repository: REPOSITORY,
      pullRequest: pullRequestWith({
        merged: true,
        mergeCommit: { oid: 'merge-1' },
        mergedAt: '2026-11-20T11:00:00Z'
      }),
      viewerLogin: 'host-developer',
      hostMerge: { head: 'head-1' }
    })

    expect(end?.action).toMatchObject({
      type: 'finish',
      outcome: {
        value: 'success',
        endedAt: Temporal.Instant.from('2026-11-20T11:00:00Z').epochMilliseconds
      }
    })
  })

  it('hands a merge that the worker did not run to the end of the task, as a merge by hand at its merge time', () => {
    const mergedByHand = pullRequestWith({
      merged: true,
      mergeCommit: { oid: 'merge-1' },
      mergedBy: { login: 'host-developer' },
      mergedAt: '2026-11-20T11:00:00Z'
    })
    const [end] = pullRequestEvents({
      repository: REPOSITORY,
      pullRequest: mergedByHand,
      viewerLogin: 'host-developer',
      workerName: 'Alpha'
    })

    expect(end?.kind).toBe('merged')
    expect(end?.action).toMatchObject({
      type: 'finish',
      intervention: {
        id: 'merge:merge-1',
        kind: 'merge',
        by: 'host-developer',
        at: Temporal.Instant.from('2026-11-20T11:00:00Z').epochMilliseconds,
        cause: PULL_REQUEST_URL
      }
    })
  })

  it('records the comment and the review of a person as a message, and not the finding of a bot', () => {
    const commented = pullRequestWith({
      comments: {
        nodes: [
          {
            id: 'comment-1',
            url: `${PULL_REQUEST_URL}#issuecomment-1`,
            createdAt: '2026-11-20T10:30:00Z',
            author: { __typename: 'User', login: 'colleague' }
          },
          {
            id: 'comment-2',
            url: `${PULL_REQUEST_URL}#issuecomment-2`,
            createdAt: '2026-11-20T10:31:00Z',
            author: { __typename: 'Bot', login: 'review-bot' }
          }
        ]
      },
      reviewThreads: {
        nodes: [
          {
            isResolved: false,
            comments: {
              nodes: [
                {
                  id: 'thread-comment-1',
                  url: `${PULL_REQUEST_URL}#discussion_r1`,
                  createdAt: '2026-11-20T10:32:00Z',
                  author: { __typename: 'Bot', login: 'review-bot' }
                }
              ]
            }
          }
        ]
      }
    })

    expect(interventionsOf(commented)).toStrictEqual([
      {
        id: 'comment:comment-1',
        kind: 'message',
        person: { name: 'colleague' },
        by: 'colleague',
        at: Temporal.Instant.from('2026-11-20T10:30:00Z').epochMilliseconds,
        cause: `${PULL_REQUEST_URL}#issuecomment-1`
      }
    ])
  })

  it('records no intervention for a merge that the host asked for, nor for the commits of its worker', () => {
    const mergedByTheHost = pullRequestWith({
      merged: true,
      mergeCommit: { oid: 'merge-1' },
      history: { nodes: [WORKER_COMMIT] }
    })

    expect(interventionsOf(mergedByTheHost, { head: 'head-1' })).toStrictEqual(
      []
    )
  })
})
