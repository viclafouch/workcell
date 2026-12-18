import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import {
  createExtensionPoint,
  type PluginSetupContext
} from '@tanstack/ai-harness'
import {
  FINISH_TASK_TEXT,
  successWithAPullRequestRefusal
} from '#/prompts/worker.ts'
import type { TaskEnd, WorkerMetadata } from '#/session/metadata.ts'

export const FINISH_TASK = 'finish_task'

type FinishRefusal = (
  metadata: WorkerMetadata,
  outcome: TaskEnd['value']
) => string | undefined | Promise<string | undefined>

export const FinishRefusals = createExtensionPoint<FinishRefusal>(
  'workcell/finish-refusals'
)

type FinishContext = Pick<
  PluginSetupContext<WorkerMetadata>,
  'collect' | 'session'
>

export async function refuseFinish(
  { collect, session }: FinishContext,
  outcome: TaskEnd['value']
) {
  const entry = await session.indexEntry()
  const metadata = entry?.metadata

  if (metadata === undefined) {
    return
  }

  const reasons = await Promise.all(
    collect(FinishRefusals).map(async (refusal) => {
      return refusal(metadata, outcome)
    })
  )
  const refusal = reasons.find((reason) => {
    return reason !== undefined
  })

  if (refusal !== undefined) {
    throw new Error(refusal)
  }
}

export const successWithAPullRequest: FinishRefusal = (
  { pullRequest },
  outcome
) => {
  return outcome === 'success' && pullRequest !== undefined
    ? successWithAPullRequestRefusal(pullRequest)
    : undefined
}

export const finishTaskDefinition = toolDefinition({
  name: FINISH_TASK,
  description: FINISH_TASK_TEXT.description,
  inputSchema: z.object({
    report: z.string().optional().describe(FINISH_TASK_TEXT.report),
    outcome: z
      .enum(['success', 'blocked', 'manual'])
      .describe(FINISH_TASK_TEXT.outcome),
    cause: z.string().describe(FINISH_TASK_TEXT.cause)
  })
})
