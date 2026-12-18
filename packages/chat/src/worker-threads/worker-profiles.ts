import type { ChatIdentity } from '#/connection/chat-surface.ts'

export type WorkerProfile = { name: string; title: string; iconUrl?: string }

export function workerProfiles(workers: readonly WorkerProfile[]) {
  const profileOf = new Map(
    workers.map((profile) => {
      return [profile.name, profile]
    })
  )

  return (worker: string): WorkerProfile => {
    return (
      profileOf.get(worker) ?? {
        name: worker,
        title: worker
      }
    )
  }
}

export function identityOfProfile({
  name,
  iconUrl
}: WorkerProfile): ChatIdentity {
  return { name, iconUrl }
}
