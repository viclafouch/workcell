import type { ListedSandboxProvider, WorkerLogger } from './lifecycle.ts'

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
