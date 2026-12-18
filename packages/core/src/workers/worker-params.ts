import type { HarnessUser } from '@tanstack/ai-harness'
import type { TaskEnd } from '#/session/metadata.ts'
import type { NewIntervention } from '#/workers/people/interventions.ts'

export type WakeWorkerParams = {
  threadId: string
  inputId: string
  message: string
  delivery: 'steer' | 'followUp'
}

export type WorkerFinish = {
  threadId: string
  report: string
  outcome: TaskEnd
  intervention?: NewIntervention
}

export type CancelWorkerParams = { threadId: string; person: HarnessUser }

export type UpdateWorkerParams = {
  threadId: string
  metadata: Readonly<Record<string, unknown>>
}
