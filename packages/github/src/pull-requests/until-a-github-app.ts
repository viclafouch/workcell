import type { PushedCommit } from '#/api/watch-query.ts'
import type { HostMerge } from './merge-metadata.ts'

export function isWorkerCommit({ message }: PushedCommit, workerName: string) {
  return message
    .toLowerCase()
    .includes(`co-authored-by: ${workerName.toLowerCase()} `)
}

export function isMergedByHand(hostMerge: HostMerge, mergedHead: string) {
  return hostMerge?.head !== mergedHead
}
