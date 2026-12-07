import type { GithubReader } from '#/api/github-reader.ts'
import { refuseFinishWithAnOpenPullRequest } from './finish-refusals.ts'
import { pullRequestMergeGate } from './merge-gate.ts'
import { taskPullRequest } from './task-pull-request.ts'

export function pullRequestPlugins(reader: GithubReader) {
  return [
    taskPullRequest,
    refuseFinishWithAnOpenPullRequest(reader),
    pullRequestMergeGate
  ]
}
