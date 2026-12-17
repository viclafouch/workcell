import { describe, expect, it, vi } from 'vitest'
import type { WakeWorkerParams, WorkerFinish } from '@workcell/core'
import { testOctokit } from '#/api/__tests__/test-octokit.ts'
import { createGithubApi } from '#/api/github-api.ts'
import { createPullRequestWatcher } from '#/pull-requests/pull-request-watcher.ts'
import {
  GITHUB_TOKEN,
  REPOSITORY,
  WORKER,
  PULL_REQUEST_URL,
  githubFake,
  openPullRequest,
  status,
  checks,
  rollup,
  SUCCEEDED_CHECK_RUNS,
  workflowRuns,
  openWatcher,
  serveGithubPerTest,
  pollTwice,
  inputIdsAndDeliveries
} from './pull-request-watcher-fixtures.ts'

describe('the pull request watch', () => {
  serveGithubPerTest()

  it('keeps watching the other pull requests when GitHub cannot find the repository of one worker', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest()
      }
    ]
    githubFake.missingRepositories = ['acme/moved']
    const { watcher } = openWatcher({
      liveWorkers: [
        {
          threadId: 'thread-moved',
          repository: 'acme/moved',
          branch: 'task-2'
        },
        WORKER
      ]
    })

    await pollTwice(watcher)

    expect(githubFake.mergeRequests).toHaveLength(1)
  })

  it('reads the failed jobs of a run on every page of its jobs', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest({
          statusCheckRollup: rollup('FAILURE', 1)
        })
      }
    ]
    githubFake.workflowRuns = workflowRuns({
      workflow: 'tests',
      conclusion: 'failure',
      jobs: [
        ...Array.from({ length: 100 }, (_, index) => {
          return { name: `shard ${index + 1}`, conclusion: 'success' }
        }),
        { name: 'shard 101', conclusion: 'failure' }
      ]
    })
    const { watcher, wakes } = openWatcher()

    await pollTwice(watcher)

    expect(
      wakes.map(({ message }) => {
        return message
      })
    ).toStrictEqual([
      expect.stringContaining(
        'The job "shard 101" failed: https://github.com/acme/app/actions/runs/1/job/shard%20101.'
      )
    ])
  })

  it('merges at the next poll once a workflow runs green again on the same head commit, while GitHub keeps its red run in the rollup', async () => {
    const redRun = {
      workflow: 'tests',
      conclusion: 'failure',
      jobs: [{ name: 'unit tests', conclusion: 'failure' }]
    }
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest({
          statusCheckRollup: rollup('FAILURE', 1),
          mergeStateStatus: 'BLOCKED'
        })
      }
    ]
    githubFake.workflowRuns = workflowRuns(redRun)
    const { watcher, wakes } = openWatcher()

    await pollTwice(watcher)
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest({
          statusCheckRollup: rollup('FAILURE', 1, SUCCEEDED_CHECK_RUNS + 1)
        })
      }
    ]
    githubFake.workflowRuns = workflowRuns(redRun, {
      workflow: 'tests',
      conclusion: 'success',
      jobs: [{ name: 'unit tests', conclusion: 'success' }]
    })
    await watcher.pollOnce()

    expect(inputIdsAndDeliveries(wakes)).toStrictEqual([
      [
        'github:acme/app#42:red-check:head-1:https://github.com/acme/app/actions/runs/1/job/unit%20tests',
        'steer'
      ]
    ])
    expect(githubFake.mergeRequests).toStrictEqual([
      { number: 42, body: { sha: 'head-1', merge_method: 'squash' } }
    ])
  })

  it('sends again after a host restart the same input ids, so the worker store drops the duplicates', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest(
          checks('FAILURE', status('code/scan', 'FAILURE'))
        )
      }
    ]
    const before = openWatcher()
    await pollTwice(before.watcher)
    const after = openWatcher()

    await pollTwice(after.watcher)

    expect(inputIdsAndDeliveries(after.wakes)).toStrictEqual(
      inputIdsAndDeliveries(before.wakes)
    )
  })

  it('ends at the next poll a merged worker that ran a turn at the first one', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest({
          merged: true,
          mergeCommit: { oid: 'merge-1' }
        })
      }
    ]
    const finishWorker = vi
      .fn<(finish: WorkerFinish) => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true)
    const { watcher, finishes } = openWatcher({ finishWorker })

    await pollTwice(watcher)
    await watcher.pollOnce()

    expect(finishes).toHaveLength(2)
  })

  it('sends again at the next poll an event that the worker failed to take', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest(
          checks('FAILURE', status('code/scan', 'FAILURE'))
        )
      }
    ]
    const wakeWorker = vi
      .fn<(wake: WakeWorkerParams) => Promise<void>>()
      .mockRejectedValueOnce(new Error('The store is down.'))
      .mockResolvedValue()
    const watcher = createPullRequestWatcher({
      github: createGithubApi(testOctokit(GITHUB_TOKEN)),
      liveWorkers: () => {
        return [WORKER]
      },
      updateWorker: async () => {},
      wakeWorker,
      postLine: async () => {},
      finishWorker: async () => {
        return true
      },
      recordIntervention: async () => {},
      pollIntervalMs: 60_000,
      logger: { info: () => {}, error: () => {} }
    })

    await pollTwice(watcher)
    await watcher.pollOnce()

    expect(
      wakeWorker.mock.calls.map(([{ inputId }]) => {
        return inputId
      })
    ).toStrictEqual([
      'github:acme/app#42:red-check:head-1:https://checks.example.com/code/scan',
      'github:acme/app#42:red-check:head-1:https://checks.example.com/code/scan'
    ])
  })
})

describe('the go of a pull request on a repository that waits for one', () => {
  serveGithubPerTest()

  it('posts one line in its thread once per ready head commit, and wakes nothing', async () => {
    const pullRequest = openPullRequest(
      checks('SUCCESS', status('Review gate', 'SUCCESS'))
    )
    githubFake.pullRequests = [
      { repository: REPOSITORY, branch: WORKER.branch, pullRequest }
    ]
    const { watcher, wakes, posts } = openWatcher({
      mergeAfterAGo: [REPOSITORY]
    })

    await pollTwice(watcher)
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: { ...pullRequest, headRefOid: 'head-2' }
      }
    ]
    await pollTwice(watcher)

    expect(wakes).toStrictEqual([])
    expect(posts).toStrictEqual([
      {
        threadId: WORKER.threadId,
        inputId: 'github:acme/app#42:ready:head-1',
        line: `Ready to merge, it waits for your go: ${PULL_REQUEST_URL}`
      },
      {
        threadId: WORKER.threadId,
        inputId: 'github:acme/app#42:ready:head-2',
        line: `Ready to merge, it waits for your go: ${PULL_REQUEST_URL}`
      }
    ])
  })

  it('posts the line of a ready head commit with the same input id after a host restart, so the thread drops the duplicate', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest(checks('SUCCESS'))
      }
    ]
    const before = openWatcher({ mergeAfterAGo: [REPOSITORY] })
    await pollTwice(before.watcher)
    const after = openWatcher({ mergeAfterAGo: [REPOSITORY] })

    await pollTwice(after.watcher)

    expect(after.posts).toStrictEqual(before.posts)
    expect(before.posts).toHaveLength(1)
  })
})
