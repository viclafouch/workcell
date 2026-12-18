import type { SandboxDefinition } from '@tanstack/ai-sandbox'
import type { WorkerLogger } from '#/workers/named-worker.ts'
import type {
  ListedSandboxProvider,
  RepositorySandboxes
} from './repository-sandboxes.ts'

export async function destroyWorkerSandboxes(
  sandboxProvider: ListedSandboxProvider,
  sharedSandboxKeys: readonly string[],
  logger: WorkerLogger
) {
  const log = logger.child({ module: 'agents' })
  const sandboxes = await sandboxProvider.list()
  const listed = sandboxes.filter(({ key }) => {
    return !sharedSandboxKeys.includes(key)
  })
  await Promise.all(
    listed.map(async ({ id }) => {
      try {
        await sandboxProvider.destroy({ id })
      } catch (error) {
        log.error({ sandboxId: id, error }, 'sandbox not destroyed at stop')
      }
    })
  )
  log.info({ count: listed.length }, 'sandboxes destroyed at stop')
}

export function sandboxKeyOf(sandbox: SandboxDefinition, threadId: string) {
  return sandbox.key({ threadId, runId: threadId })
}

export function sandboxKeysOf(
  sandboxes: RepositorySandboxes,
  threadId: string
) {
  return Object.values(sandboxes).map(({ sandbox }) => {
    return sandboxKeyOf(sandbox, threadId)
  })
}

export async function destroySandboxesUnderKeys(
  keys: ReadonlySet<string>,
  sandboxProvider: ListedSandboxProvider
) {
  const listed = await sandboxProvider.list()
  const owned = listed.filter(({ key }) => {
    return keys.has(key)
  })
  await Promise.all(
    owned.map(({ id }) => {
      return sandboxProvider.destroy({ id })
    })
  )

  return owned.length
}

type DestroyOwnedSandboxesParams = {
  sandboxes: RepositorySandboxes
  sandboxProvider: ListedSandboxProvider
  threadId: string
}

export async function destroyOwnedSandboxes({
  sandboxes,
  sandboxProvider,
  threadId
}: DestroyOwnedSandboxesParams) {
  return destroySandboxesUnderKeys(
    new Set(sandboxKeysOf(sandboxes, threadId)),
    sandboxProvider
  )
}
