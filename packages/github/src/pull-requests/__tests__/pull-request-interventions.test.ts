import { describe, expect, it } from 'vitest'
import {
  COLLEAGUE,
  VIEWER,
  REPOSITORY,
  WORKER,
  githubFake,
  openPullRequest,
  openWatcher,
  serveGithubPerTest,
  pollTwice
} from './pull-request-watcher-fixtures.ts'

describe('the interventions of a person in the pull request of a worker', () => {
  serveGithubPerTest()

  const MERGED_BY_HAND_AFTER_A_PERSON_COMMIT = openPullRequest({
    merged: true,
    mergeCommit: { oid: 'merge-1' },
    mergedBy: { login: VIEWER },
    history: {
      nodes: [
        {
          commit: {
            oid: 'person-1',
            url: 'https://github.com/acme/app/commit/person-1',
            messageHeadline: 'Tweak the copy',
            message: 'Tweak the copy',
            committedDate: '2026-11-20T10:00:00Z',
            author: { name: 'Host Developer', user: { login: VIEWER } }
          }
        }
      ]
    }
  })

  it('records a commit of a person once while the worker holds its end, hands the merge by hand to each try of the end, and does the same after a restart', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: MERGED_BY_HAND_AFTER_A_PERSON_COMMIT
      }
    ]
    const { watcher, interventions, finishes } = openWatcher({
      finishWorker: async () => {
        return false
      }
    })
    const restarted = openWatcher()

    await pollTwice(watcher)
    await watcher.pollOnce()
    await pollTwice(restarted.watcher)

    const recordedIds = (recorded: typeof interventions) => {
      return recorded.map(({ threadId, intervention }) => {
        return `${threadId} ${intervention.id}`
      })
    }
    const endInterventionIds = finishes.map(({ intervention }) => {
      return intervention?.id
    })

    expect(recordedIds(interventions)).toStrictEqual([
      'thread-1 commit:person-1'
    ])
    expect(recordedIds(restarted.interventions)).toStrictEqual(
      recordedIds(interventions)
    )
    expect(endInterventionIds).toStrictEqual(['merge:merge-1', 'merge:merge-1'])
  })

  it('hands no merge by hand to the end of the task for the merge that the host asked for', async () => {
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
    const { watcher, interventions, finishes } = openWatcher({
      liveWorkers: [{ ...WORKER, hostMerge: { head: 'head-1' } }]
    })

    await pollTwice(watcher)

    expect(interventions).toStrictEqual([])
    expect(finishes).toHaveLength(1)
    expect(finishes[0]?.intervention).toBeUndefined()
  })

  it('records the comment of a person once when it wakes the worker', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest({
          comments: {
            nodes: [
              {
                id: 'comment-1',
                url: 'https://github.com/acme/app/pull/42#issuecomment-1',
                createdAt: '2026-11-20T10:30:00Z',
                author: COLLEAGUE
              }
            ]
          }
        })
      }
    ]
    const { watcher, interventions, wakes } = openWatcher()

    await pollTwice(watcher)
    await watcher.pollOnce()

    expect(
      interventions.map(({ intervention }) => {
        return intervention.id
      })
    ).toStrictEqual(['comment:comment-1'])
    expect(
      wakes.filter(({ inputId }) => {
        return inputId.endsWith(':comment:comment-1')
      })
    ).toHaveLength(1)
  })

  it('names the GitHub person of a commit and of a merge by hand, with their face', async () => {
    githubFake.pullRequests = [
      {
        repository: REPOSITORY,
        branch: WORKER.branch,
        pullRequest: openPullRequest({
          merged: true,
          mergeCommit: { oid: 'merge-2' },
          mergedBy: {
            login: VIEWER,
            avatarUrl: 'https://avatars.example.com/viewer'
          },
          history: {
            nodes: [
              {
                commit: {
                  oid: 'person-2',
                  url: 'https://github.com/acme/app/commit/person-2',
                  messageHeadline: 'Tweak the copy',
                  message: 'Tweak the copy',
                  committedDate: '2026-11-20T10:00:00Z',
                  author: {
                    name: 'Host Developer',
                    user: {
                      login: 'colleague',
                      avatarUrl: 'https://avatars.example.com/colleague'
                    }
                  }
                }
              }
            ]
          }
        })
      }
    ]
    const { watcher, interventions, finishes } = openWatcher({
      finishWorker: async () => {
        return false
      }
    })

    await pollTwice(watcher)

    expect(interventions[0]?.intervention.person).toStrictEqual({
      name: 'colleague',
      avatarUrl: 'https://avatars.example.com/colleague'
    })
    expect(finishes[0]?.intervention?.person).toStrictEqual({
      name: VIEWER,
      avatarUrl: 'https://avatars.example.com/viewer'
    })
  })
})
