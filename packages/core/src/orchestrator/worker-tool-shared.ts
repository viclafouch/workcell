import type { HarnessUser } from '@tanstack/ai-harness'
import type { IsStarter } from '#/host/allowed-senders.ts'
import { STARTER_RULE } from '#/prompts/orchestrator.ts'
import type { ViewWorkers } from '#/workers/view/worker-view-reader.ts'
import { workerViewSchema } from '#/workers/view/worker-view.ts'
import type { Workers } from '#/workers/workers.ts'
import { toolError } from './tool-errors.ts'
import type { WaysIn } from './ways-in.ts'

export type WorkerToolsParams = {
  workers: Workers
  waysIn: WaysIn
  viewWorkers: ViewWorkers
  isStarter: IsStarter
  repositories: readonly string[]
}

type LiveWorkers = Awaited<ReturnType<Workers['listWorkers']>>

export const workerSummarySchema = workerViewSchema.pick({
  name: true,
  repository: true,
  topic: true,
  subject: true,
  phase: true,
  command: true,
  spentUsd: true,
  budgetUsd: true,
  branch: true,
  pullRequest: true,
  waits: true,
  outcome: true,
  report: true
})

export const workerHandleSchema = workerSummarySchema.pick({ name: true })

export const liveSummarySchema = workerSummarySchema.omit({
  outcome: true,
  report: true
})

export function writeAnnotations(effect: {
  destructive: boolean
  idempotent: boolean
  openWorld: boolean
}) {
  return {
    readOnlyHint: false,
    destructiveHint: effect.destructive,
    idempotentHint: effect.idempotent,
    openWorldHint: effect.openWorld
  }
}

export function busyLine(workers: LiveWorkers, subject: string | undefined) {
  const busy = workers.find((worker) => {
    return subject !== undefined && worker.subject === subject
  })

  return busy === undefined || subject === undefined
    ? ''
    : ` ${busy.name} already works on ${subject}: follow it in its thread.`
}

export function starterOnlyRefusal(action: string, more = '') {
  return toolError(
    'not_allowed',
    `The user of this message may not ${action}. ${STARTER_RULE} Ask an allowed starter to do it.${more}`
  )
}

export function requireStarter(
  isStarter: IsStarter,
  user: HarnessUser | undefined,
  action: string
): asserts user is HarnessUser {
  if (!isStarter(user)) {
    throw starterOnlyRefusal(action)
  }
}

export function liveWorkerFinder(workers: Workers) {
  return async (name: string) => {
    const live = await workers.listWorkers()
    const worker = live.find((candidate) => {
      return candidate.name.toLowerCase() === name.toLowerCase()
    })

    if (worker === undefined) {
      const names = live.map((candidate) => {
        return candidate.name
      })

      throw toolError(
        'unknown_worker',
        names.length === 0
          ? `No live worker is named ${name}: no worker runs now.`
          : `No live worker is named ${name}. The live workers: ${names.join(', ')}.`
      )
    }

    return worker
  }
}
