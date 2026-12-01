import { describe, expect, it } from 'vitest'
import {
  checks,
  githubFake,
  openPullRequest,
  openWatcher,
  pollTwice,
  PULL_REQUEST_URL,
  REPOSITORY,
  serveGithubPerTest,
  WORKER
} from './pull-request-watcher-fixtures.ts'

describe('the pull request watch with a token that cannot read the branch protection', () => {
  serveGithubPerTest()

  it('still records the pull request of the branch', async () => {
    githubFake.branchProtectionHidden = true
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest({
          ...checks('PENDING'),
          baseRef: {
            rules: { nodes: [] },
            branchProtectionRule: { requiresLinearHistory: true },
            refUpdateRule: { requiresLinearHistory: false }
          }
        })
      }
    ]
    const { watcher, updates, lines } = openWatcher()

    await pollTwice(watcher)

    expect(
      lines.filter((line) => {
        return line.startsWith('pull request poll failed')
      })
    ).toStrictEqual([])
    expect(updates).toStrictEqual([
      {
        threadId: WORKER.threadId,
        metadata: { pullRequest: PULL_REQUEST_URL }
      }
    ])
  })
})
