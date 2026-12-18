import type { HarnessHost, PendingWait } from '@tanstack/ai-harness'
import { HOST_USER } from '#/host/access.ts'
import type { Intervention, WorkerMetadata } from '#/session/metadata.ts'
import type { WorkerHarness } from '#/workers/harness.ts'

export type NewIntervention = Omit<Intervention, 'at'> & { at?: number }

export type RecordInterventionParams = {
  threadId: string
  intervention: NewIntervention
}

export type WorkerHost = { host: HarnessHost; harness: WorkerHarness }

const KIND_OF_ANSWERED_WAIT: Readonly<
  Partial<Record<PendingWait['kind'], Intervention['kind']>>
> = {
  question: 'answer',
  human: 'budget',
  approval: 'approval'
}

export function interventionOfAnswer(
  wait: Pick<PendingWait, 'kind' | 'message'>
) {
  return {
    kind: KIND_OF_ANSWERED_WAIT[wait.kind] ?? 'answer',
    cause: wait.message
  }
}

export function withIntervention(
  metadata: WorkerMetadata,
  intervention: NewIntervention
): WorkerMetadata {
  const recorded = metadata.interventions ?? []
  const isRecorded = recorded.some(({ id }) => {
    return id === intervention.id
  })
  const at = intervention.at ?? Temporal.Now.instant().epochMilliseconds

  return isRecorded
    ? metadata
    : { ...metadata, interventions: [...recorded, { ...intervention, at }] }
}

export async function recordIntervention(
  { host, harness }: WorkerHost,
  { threadId, intervention }: RecordInterventionParams
) {
  await host.sessions.update({
    user: HOST_USER,
    harness,
    threadId,
    update: (current) => {
      return current.metadata === undefined
        ? {}
        : { metadata: withIntervention(current.metadata, intervention) }
    }
  })
}
