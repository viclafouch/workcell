import { describe, expect, it } from 'vitest'
import {
  checks,
  githubFake,
  openPullRequest,
  openWatcher,
  pollTwice,
  PULL_REQUEST_URL,
  REPOSITORY,
  rollup,
  serveGithubPerTest,
  WORKER,
  workflowRuns
} from './pull-request-watcher-fixtures.ts'

describe('the pull request watch of a host with no chat', () => {
  serveGithubPerTest()

  it('writes the line to the log when the host has no chat', async () => {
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
    const { watcher, wakes, lines } = openWatcher({ withChat: false })

    await pollTwice(watcher)

    expect(wakes).toStrictEqual([])
    expect(lines).toContain(
      `Validate risk failed on ${PULL_REQUEST_URL}, a person clears it: https://github.com/acme/app/actions/runs/1/job/Validate%20risk {"threadId":"${WORKER.threadId}"}`
    )
  })
})
