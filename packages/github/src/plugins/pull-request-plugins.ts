import type { GithubOctokit } from '#/api/github-octokit.ts'
import type { GithubReader } from '#/api/github-reader.ts'
import { createReviewThreadWriter } from '#/api/review-thread-writer.ts'
import { refuseFinishWithAnOpenPullRequest } from './finish-refusals.ts'
import { pullRequestMergeGate } from './merge-gate.ts'
import { reviewThreadTools } from './review-threads.ts'
import { taskPullRequest } from './task-pull-request.ts'

type PullRequestPluginsParams = { octokit: GithubOctokit; reader: GithubReader }

export function pullRequestPlugins({
  octokit,
  reader
}: PullRequestPluginsParams) {
  return [
    taskPullRequest,
    refuseFinishWithAnOpenPullRequest(reader),
    pullRequestMergeGate,
    reviewThreadTools({ reader, writer: createReviewThreadWriter(octokit) })
  ]
}
