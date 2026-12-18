import type { HarnessUser } from '@tanstack/ai-harness'
import type { WorkerMetadata } from '#/session/metadata.ts'

export type WorkerTask = {
  starter: HarnessUser
  task: string
  repository: string
  entrySkill?: string
  subject?: string
  originThreadId?: string
  branch?: string
  inputId?: string
}

export type OnWorkerStart = (
  worker: WorkerMetadata & { threadId: string }
) => Promise<Readonly<Record<string, unknown>>>
