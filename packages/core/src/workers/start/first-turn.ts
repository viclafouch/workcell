import type { HarnessSession } from '@tanstack/ai-harness'
import { logMcpServerChanges } from '#/host/mcp-server-log.ts'
import type { WorkerMetadata } from '#/session/metadata.ts'
import type { ServesSkill } from '#/skills/served-skills.ts'
import type { WorkerHarness } from '#/workers/harness.ts'
import type { WorkerLog } from '#/workers/named-worker.ts'
import { whenCommandListed } from '#/workers/view/listed-command.ts'
import type { OnWorkerStart, WorkerTask } from './worker-task.ts'

export type OpenedWorker = {
  session: HarnessSession<WorkerHarness>
  metadata: WorkerMetadata
}

type StartHookParams = {
  session: HarnessSession<WorkerHarness>
  metadata: WorkerMetadata
  log: WorkerLog
  onWorkerStart: OnWorkerStart
}

export async function runStartHook({
  session,
  metadata,
  log,
  onWorkerStart
}: StartHookParams) {
  try {
    const started = await onWorkerStart({
      threadId: session.threadId,
      ...metadata
    })
    await session.updateIndexEntry((current) => {
      return current.metadata === undefined
        ? {}
        : { metadata: { ...started, ...current.metadata } }
    })
  } catch (error) {
    log.error({ error }, 'worker start hook failed')
  }
}

export async function driveFirstTurn(
  session: HarnessSession<WorkerHarness>,
  log: WorkerLog
) {
  const stopListening = logMcpServerChanges(session, log)

  try {
    await session.whenIdle()
    log.info({ usage: session.usage().total }, 'first turn settled')
  } catch (error) {
    log.error({ error }, 'worker turn failed')
  } finally {
    stopListening()
    await session.close()
  }
}

export async function sendFirstInput(
  session: HarnessSession,
  {
    task,
    entrySkill,
    inputId
  }: Pick<WorkerTask, 'task' | 'entrySkill' | 'inputId'>,
  servesSkill: ServesSkill
) {
  if (entrySkill === undefined) {
    await session.send(task, { inputId }).receipt

    return
  }

  await whenCommandListed(session, entrySkill, servesSkill)
  await session.runCommand({ name: entrySkill, input: task, inputId })
}
