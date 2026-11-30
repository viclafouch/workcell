import type { PushedCommit } from '#/api/github-api.ts'

export function isWorkerCommit({ message }: PushedCommit, workerName: string) {
  return message
    .toLowerCase()
    .includes(`co-authored-by: ${workerName.toLowerCase()} `)
}

export function isMergedByHand(workerRanMerge: boolean | undefined) {
  return workerRanMerge !== true
}
