import { randomUUIDv7 } from 'node:crypto'
import type { HarnessHost, PermissionMode } from '@tanstack/ai-harness'
import { InMemoryLockStore } from '@tanstack/ai/locks'
import { HOST_USER } from '#/host/access.ts'
import { refusalOf, type IsStarter } from '#/host/allowed-senders.ts'
import type { WorkerMetadata } from '#/session/metadata.ts'
import type { ServesSkill } from '#/skills/served-skills.ts'
import type { WorkerHarness } from '#/workers/harness.ts'
import type { WorkerLogger } from '#/workers/named-worker.ts'
import type { WorkerRegistry } from '#/workers/worker-registry.ts'
import {
  driveFirstTurn,
  runStartHook,
  sendFirstInput,
  type OpenedWorker
} from './first-turn.ts'
import {
  refuseSecondWorker,
  refuseWithoutPlace,
  UnknownRepositoryError
} from './start-refusals.ts'
import { pickFreeName } from './worker-names.ts'
import type { OnWorkerStart, WorkerTask } from './worker-task.ts'

const WORKERS_LOCK = 'workcell/workers'

export type StartWorkerOptions = {
  host: HarnessHost
  harness: WorkerHarness
  isStarter: IsStarter
  repositories: readonly string[]
  workerNames: readonly string[]
  permissionMode: PermissionMode
  logger: WorkerLogger
  capacity: number
  model: string
  servesSkill: ServesSkill
  onWorkerStart?: OnWorkerStart
}

type WorkerStarterParams = StartWorkerOptions & {
  registry: Pick<
    WorkerRegistry,
    'readWorkers' | 'findWorkerOfInput' | 'findSameTask'
  >
}

async function noStartMetadata() {
  return {}
}

export function createWorkerStarter({
  host,
  harness,
  registry,
  isStarter,
  repositories,
  workerNames,
  permissionMode,
  logger,
  capacity,
  model,
  servesSkill,
  onWorkerStart = noStartMetadata
}: WorkerStarterParams) {
  const locks = new InMemoryLockStore()

  const openNamedWorker = async (
    workerTask: WorkerTask
  ): Promise<OpenedWorker> => {
    const { starter, ...taskFields } = workerTask

    if (!isStarter(starter)) {
      throw refusalOf(starter)
    }

    const workers = await registry.readWorkers()
    refuseSecondWorker(workers, workerTask)
    refuseWithoutPlace(workers, capacity)
    const liveNames = new Set(
      workers.map(({ name }) => {
        return name
      })
    )
    const metadata: WorkerMetadata = {
      name: pickFreeName(workerNames, liveNames),
      model,
      ...taskFields
    }
    const session = await host.open(harness, {
      threadId: randomUUIDv7(),
      user: starter
    })
    await session.updateIndexEntry({
      title: `${metadata.name} · ${taskFields.subject ?? taskFields.task}`,
      metadata
    })

    return { session, metadata }
  }

  const runNewWorker = async ({ session, metadata }: OpenedWorker) => {
    const { threadId } = session
    const { name, task, entrySkill, inputId } = metadata
    const log = logger.child({ module: 'agents', threadId, name })
    await runStartHook({ session, metadata, log, onWorkerStart })

    try {
      await session.setPluginSetting({ key: 'mode', value: permissionMode })
      await sendFirstInput(session, { task, entrySkill, inputId }, servesSkill)
    } catch (error) {
      await session.close()
      await host.sessions.delete({ user: HOST_USER, threadId })
      throw error
    }

    log.info({ entrySkill }, 'worker started')

    return {
      threadId,
      name,
      isNew: true,
      firstTurn: driveFirstTurn(session, log)
    }
  }

  return async (workerTask: WorkerTask) => {
    const { repository, inputId } = workerTask

    if (!repositories.includes(repository)) {
      throw new UnknownRepositoryError(
        `No sandbox runs the repository ${repository}. The workers run ${repositories.join(', ')}.`
      )
    }

    const opening = await locks.withLock(WORKERS_LOCK, async () => {
      const started =
        inputId === undefined
          ? await registry.findSameTask(workerTask)
          : ((await registry.findWorkerOfInput(inputId)) ??
            (await registry.findSameTask(workerTask)))

      return started === undefined
        ? { opened: await openNamedWorker(workerTask) }
        : { started }
    })

    if (opening.started !== undefined) {
      const { threadId, name } = opening.started

      return { threadId, name, isNew: false, firstTurn: Promise.resolve() }
    }

    return runNewWorker(opening.opened)
  }
}
