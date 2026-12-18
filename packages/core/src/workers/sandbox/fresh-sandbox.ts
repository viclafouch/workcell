import type { RunContext } from '@tanstack/ai-harness'
import type {
  SandboxDefinition,
  SandboxInstanceStore
} from '@tanstack/ai-sandbox'
import type { ListSandboxes } from '#/sandbox/library-sandbox.ts'
import { restoreChanges, type WorkerChanges } from './changes.ts'
import type { RepositorySandbox } from './repository-sandboxes.ts'
import type { SetupAttempt } from './setup-retry.ts'
import type { StepLog } from './setup-steps.ts'
import { labelledStep, type SetupLabels } from './step-names.ts'
import { destroySandboxesUnderKeys, sandboxKeyOf } from './stop-sandboxes.ts'

export type PrebuildReady = (
  threadId: string,
  signal: AbortSignal
) => Promise<void>

type DiscardSandboxParams = {
  sandbox: SandboxDefinition
  threadId: string
  listSandboxes: ListSandboxes
  instances: SandboxInstanceStore
  log: StepLog
}

export async function discardSandbox({
  sandbox,
  threadId,
  listSandboxes,
  instances,
  log
}: DiscardSandboxParams) {
  const key = sandboxKeyOf(sandbox, threadId)

  try {
    await destroySandboxesUnderKeys(new Set([key]), {
      list: listSandboxes,
      destroy: async (input) => {
        return sandbox.provider.destroy(input)
      }
    })
  } catch (error) {
    log.error({ error }, 'failed sandbox not destroyed')
  }

  try {
    await instances.delete(key)
  } catch (error) {
    log.error({ error }, 'failed sandbox record not deleted')
  }
}

type PrebuildWait = (signal: AbortSignal) => Promise<void>

export function prebuildWaitOf(
  { prebuild }: RepositorySandbox,
  prebuildReady: PrebuildReady,
  run: RunContext
): PrebuildWait | null {
  return prebuild === undefined
    ? null
    : async (signal) => {
        await prebuildReady(run.threadId, signal)
      }
}

type CreateFreshParams = {
  sandbox: SandboxDefinition
  setupLabels: SetupLabels | undefined
  waitForPrebuild: PrebuildWait | null
  run: RunContext
  attempt: SetupAttempt
  instances: SandboxInstanceStore
  changes: WorkerChanges
  log: StepLog
}

export async function createFresh({
  sandbox,
  setupLabels,
  waitForPrebuild,
  run,
  attempt: { steps, signal },
  instances,
  changes,
  log
}: CreateFreshParams) {
  if (waitForPrebuild !== null) {
    steps.start({ step: 'prebuild' })
    await waitForPrebuild(signal)
  }

  const handle = await sandbox.ensure({
    threadId: run.threadId,
    runId: run.runId,
    store: instances,
    signal,
    onStep: (step) => {
      steps.start(labelledStep(step, setupLabels))
    }
  })
  const saved = await changes.load(run.threadId)

  if (saved === undefined) {
    return handle
  }

  steps.start({ step: 'restore' })
  await restoreChanges(handle, saved, signal)
  log.info(
    { branch: saved.branch, bytes: saved.bundle.byteLength },
    'worker changes restored'
  )

  return handle
}
