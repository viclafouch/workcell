import { describe, expect, it } from 'vitest'
import { timersKeepingTheProcessAlive } from '@workcell/core/testing'
import {
  githubDelivery,
  openGithubBridge
} from '#/webhooks/__tests__/github-deliveries.ts'
import {
  COLLEAGUE,
  EARLIER,
  PULL_REQUEST_URL,
  REPOSITORY,
  WORKER,
  githubFake,
  openPullRequest,
  openWatcher,
  serveGithubPerTest
} from './pull-request-watcher-fixtures.ts'

function commentedPullRequest() {
  return [
    {
      repository: REPOSITORY,
      branch: WORKER.branch,
      pullRequest: openPullRequest({
        comments: {
          nodes: [
            {
              id: 'comment-1',
              url: `${PULL_REQUEST_URL}#c1`,
              createdAt: EARLIER,
              author: COLLEAGUE
            }
          ]
        }
      })
    }
  ]
}

describe('the pull request watch on GitHub events', () => {
  serveGithubPerTest()

  it('reads the pull request of a worker on each event of its repository, and wakes the worker once for one comment', async () => {
    githubFake.pullRequests = commentedPullRequest()
    const { watcher, wakes } = openWatcher({ onEvents: true })
    await using bridge = openGithubBridge(watcher.triggers)

    for (const event of ['issue_comment', 'pull_request_review', 'status']) {
      // oxlint-disable-next-line no-await-in-loop -- GitHub sends its deliveries one after the other
      await bridge.route.fetch(
        githubDelivery({
          event,
          payload: {
            repository: { full_name: REPOSITORY },
            issue: { pull_request: {} }
          }
        })
      )
    }

    expect(
      wakes.map(({ inputId }) => {
        return inputId
      })
    ).toStrictEqual([expect.stringContaining('comment-1')])
  })

  it('reads nothing for an event of a repository that no worker works on', async () => {
    githubFake.pullRequests = commentedPullRequest()
    const { watcher, wakes } = openWatcher({ onEvents: true })
    await using bridge = openGithubBridge(watcher.triggers)

    await bridge.route.fetch(
      githubDelivery({
        event: 'pull_request',
        payload: { repository: { full_name: 'other/app' } }
      })
    )

    expect(githubFake.requests).toBe(0)
    expect(wakes).toStrictEqual([])
  })

  it('reads every pull request once at its start, then keeps no timer alive while it waits for events', async () => {
    githubFake.pullRequests = commentedPullRequest()
    const { watcher, updates } = openWatcher({ onEvents: true })
    const timersBefore = timersKeepingTheProcessAlive()

    await using _watching = watcher.start()

    await expect
      .poll(() => {
        return updates
      })
      .toStrictEqual([
        {
          threadId: WORKER.threadId,
          metadata: { pullRequest: PULL_REQUEST_URL }
        }
      ])

    expect(timersKeepingTheProcessAlive()).toBeLessThanOrEqual(timersBefore)
  })
})
