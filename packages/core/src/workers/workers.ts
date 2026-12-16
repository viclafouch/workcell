import { randomUUIDv7 } from 'node:crypto'
import type {
  HarnessHost,
  HarnessSession,
  HarnessUser,
  PermissionMode
} from '@tanstack/ai-harness'
import { InMemoryLockStore } from '@tanstack/ai/locks'
import { HOST_USER } from '#/host/access.ts'
import { refusalOf, type IsStarter } from '#/host/allowed-senders.ts'
import { logMcpServerChanges } from '#/host/mcp-server-log.ts'
import { hostInputId } from '#/inputs/host-input.ts'
import type { MessageReader } from '#/inputs/message-files.ts'
import type { TaskEnd, WorkerMetadata } from '#/session/metadata.ts'
import type { ServesSkill } from '#/skills/served-skills.ts'
import type { WorkerHarness } from './harness.ts'
import {
  recordIntervention,
  type NewIntervention,
  type RecordInterventionParams
} from './interventions.ts'
import type { WorkerLifecycle, WorkerLogger } from './lifecycle.ts'
import { whenCommandListed } from './listed-command.ts'
import {
  listedWorkerOf,
  trackWorkerChanges,
  type ListedWorker,
  type OnWorkerChange
} from './live-workers.ts'
import {
  answerWorkerApproval,
  answerWorkerWait,
  sendWorkerMessage,
  stopWorkerTurn,
  submitInput,
  type AnswerWaitParams,
  type MessageWorkerParams,
  type StopWorkerParams,
  type WorkerApproval
} from './person-inputs.ts'
import { pickFreeName } from './worker-names.ts'
import { readLastReply } from './worker-reply.ts'

const WORKERS_LOCK = 'workcell/workers'

type WorkerLog = ReturnType<WorkerLogger['child']>

type WorkersOptions = {
  host: HarnessHost
  harness: WorkerHarness
  lifecycle: WorkerLifecycle
  isStarter: IsStarter
  repositories: readonly string[]
  workerNames: readonly string[]
  permissionMode: PermissionMode
  logger: WorkerLogger
  readMessage: MessageReader
  capacity: number
  model: string
  servesSkill: ServesSkill
  onWorkerStart?: OnWorkerStart
}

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

type CancelWorkerParams = { threadId: string; person: HarnessUser }

export type UpdateWorkerParams = {
  threadId: string
  metadata: Readonly<Record<string, unknown>>
}

export class NoFreePlaceError extends Error {
  readonly capacity: number

  readonly holders: readonly string[]

  constructor(capacity: number, holders: readonly string[]) {
    super(
      `The project runs ${capacity} ${capacity === 1 ? 'worker' : 'workers'} at most, and ${holders.join(', ')} ${holders.length === 1 ? 'holds' : 'hold'} every place: a new worker starts once one of their tasks ends.`
    )
    this.name = 'NoFreePlaceError'
    this.capacity = capacity
    this.holders = holders
  }
}

async function cancelWorkerTask(
  options: Pick<WorkersOptions, 'host' | 'harness' | 'lifecycle'>,
  { threadId, person }: CancelWorkerParams
) {
  const finish: WorkerFinish = {
    threadId,
    report: `${person.id} cancelled the task.`,
    outcome: { value: 'blocked', cause: `cancelled by ${person.id}` },
    intervention: { id: cancelIdOf(threadId), kind: 'stop', by: person.id }
  }
  await stopWorkerTurn(options, { threadId, user: person })

  if (await finishIdleWorker(options, finish)) {
    return
  }

  await using session = await options.host.open(options.harness, {
    user: HOST_USER,
    threadId
  })
  await session.whenIdle()
  await finishIdleWorker(options, finish)
}

export function cancelIdOf(threadId: string) {
  return `cancel:${threadId}`
}

export class WorkerBusyError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WorkerBusyError'
  }
}

export class UnknownRepositoryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnknownRepositoryError'
  }
}

function refuseSecondWorker(
  workers: ListedWorker[],
  { subject, branch }: WorkerTask
) {
  const busy = workers.find((worker) => {
    return (
      (subject !== undefined && worker.subject === subject) ||
      (branch !== undefined && worker.branch === branch)
    )
  })

  if (busy !== undefined) {
    throw new WorkerBusyError(
      `${busy.name} already works on ${busy.subject ?? busy.branch}: steer it with a message, or wait until it finishes.`
    )
  }
}

function refuseWithoutPlace(workers: ListedWorker[], capacity: number) {
  if (workers.length >= capacity) {
    throw new NoFreePlaceError(
      capacity,
      workers.map(({ name }) => {
        return name
      })
    )
  }
}

function freePlacesOf(
  readWorkers: () => Promise<ListedWorker[]>,
  capacity: number
) {
  return async () => {
    const workers = await readWorkers()

    return Math.max(capacity - workers.length, 0)
  }
}

async function noStartMetadata() {
  return {}
}

type OpenedWorker = {
  session: HarnessSession<WorkerHarness>
  metadata: WorkerMetadata
}

type StartHookParams = {
  session: HarnessSession<WorkerHarness>
  metadata: WorkerMetadata
  log: WorkerLog
  onWorkerStart: OnWorkerStart
}

async function runStartHook({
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

async function driveFirstTurn(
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

function liveWorkerTracker(
  options: Pick<WorkersOptions, 'host' | 'harness' | 'lifecycle' | 'logger'>,
  readWorkers: () => Promise<ListedWorker[]>
) {
  return (onChange: OnWorkerChange = () => {}) => {
    return trackWorkerChanges({ ...options, readWorkers, onChange })
  }
}

async function finishIdleWorker(
  {
    host,
    harness,
    lifecycle
  }: Pick<WorkersOptions, 'host' | 'harness' | 'lifecycle'>,
  { threadId, report, outcome, intervention }: WorkerFinish
) {
  const view = await host.observe(harness, { user: HOST_USER, threadId })
  const { status, usage, plugins } = await view.snapshot()

  if (status === 'running' || lifecycle.isQueued(threadId)) {
    return false
  }

  const entry = await host.sessions.get({ user: HOST_USER, threadId })
  const worker = entry === undefined ? undefined : listedWorkerOf(entry)

  if (worker === undefined || entry?.archived === true) {
    return true
  }

  await lifecycle.finish({
    worker: { threadId, name: worker.name },
    report,
    outcome,
    intervention,
    spending: { usage, plugins },
    updateIndexEntry: async (update) => {
      return host.sessions.update({
        user: HOST_USER,
        harness,
        threadId,
        update
      })
    }
  })

  return true
}

async function sendFirstInput(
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

export function createWorkers({
  host,
  harness,
  lifecycle,
  isStarter,
  repositories,
  workerNames,
  permissionMode,
  logger,
  readMessage,
  capacity,
  model,
  servesSkill,
  onWorkerStart = noStartMetadata
}: WorkersOptions) {
  const locks = new InMemoryLockStore()

  const readWorkers = async (withArchived = false): Promise<ListedWorker[]> => {
    const { entries } = await host.sessions.list({
      user: HOST_USER,
      harness: harness.name,
      withArchived
    })

    return entries.flatMap((entry) => {
      return listedWorkerOf(entry) ?? []
    })
  }

  const readFinishedWorkers = async (since: Temporal.Instant) => {
    const { entries } = await host.sessions.list({
      user: HOST_USER,
      harness: harness.name,
      withArchived: true
    })

    return entries.flatMap((entry) => {
      const worker = entry.archived === true ? listedWorkerOf(entry) : undefined
      const outcome = worker?.outcome

      return worker !== undefined &&
        outcome !== undefined &&
        outcome.changedAt >= since.epochMilliseconds
        ? [{ ...worker, outcome }]
        : []
    })
  }

  const trackLiveWorkers = liveWorkerTracker(
    { host, harness, lifecycle, logger },
    readWorkers
  )

  const findWorkerOfInput = async (inputId: string) => {
    const workers = await readWorkers(true)

    return workers.find((worker) => {
      return worker.inputId === inputId
    })
  }

  const findSameTask = async ({
    starter,
    repository,
    task,
    subject
  }: WorkerTask) => {
    const workers = await readWorkers()

    return workers.find((worker) => {
      return (
        worker.starterId === starter.id &&
        worker.repository === repository &&
        worker.task === task &&
        worker.subject === subject
      )
    })
  }

  const takenInputIds = async () => {
    const workers = await readWorkers(true)

    return new Set(
      workers.flatMap(({ inputId }) => {
        return inputId ?? []
      })
    )
  }

  const openNamedWorker = async (
    workerTask: WorkerTask
  ): Promise<OpenedWorker> => {
    const { starter, ...taskFields } = workerTask

    if (!isStarter(starter)) {
      throw refusalOf(starter)
    }

    const workers = await readWorkers()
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

  const startWorker = async (workerTask: WorkerTask) => {
    const { repository, inputId } = workerTask

    if (!repositories.includes(repository)) {
      throw new UnknownRepositoryError(
        `No sandbox runs the repository ${repository}. The workers run ${repositories.join(', ')}.`
      )
    }

    const opening = await locks.withLock(WORKERS_LOCK, async () => {
      const started =
        inputId === undefined
          ? await findSameTask(workerTask)
          : ((await findWorkerOfInput(inputId)) ??
            (await findSameTask(workerTask)))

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

  const listWorkers = async () => {
    const workers = await readWorkers()

    return Promise.all(
      workers.map(async (worker) => {
        const view = await host.observe(harness, {
          user: HOST_USER,
          threadId: worker.threadId
        })
        const { status } = await view.snapshot()
        const liveStatus = lifecycle.isQueued(worker.threadId)
          ? 'queued'
          : status

        return { ...worker, liveStatus }
      })
    )
  }

  const wakeWorker = async ({
    threadId,
    inputId,
    message,
    delivery
  }: WakeWorkerParams) => {
    const entry = await host.sessions.get({ user: HOST_USER, threadId })
    const owner = entry?.members.find(({ role }) => {
      return role === 'owner'
    })

    if (owner === undefined) {
      throw new Error(`The worker of the thread ${threadId} has no starter.`)
    }

    await submitInput(
      { host, harness },
      {
        threadId,
        user: { id: owner.userId },
        input: { op: delivery, message },
        inputId: hostInputId(inputId)
      }
    )
  }

  const finishWorker = async (finish: WorkerFinish) => {
    return finishIdleWorker({ host, harness, lifecycle }, finish)
  }

  const updateWorker = async ({ threadId, metadata }: UpdateWorkerParams) => {
    await host.sessions.update({
      user: HOST_USER,
      harness,
      threadId,
      update: (current) => {
        return current.metadata === undefined
          ? {}
          : { metadata: { ...current.metadata, ...metadata } }
      }
    })
  }

  const messageWorker = async (params: MessageWorkerParams) => {
    await sendWorkerMessage({ host, harness, readMessage }, params)
  }

  const answerApproval = async (approval: WorkerApproval) => {
    return answerWorkerApproval({ host, harness }, approval)
  }

  const stopWorker = async (stop: StopWorkerParams) => {
    return stopWorkerTurn({ host, harness }, stop)
  }

  const recordWorkerIntervention = async (params: RecordInterventionParams) => {
    await recordIntervention({ host, harness }, params)
  }

  const recover = async () => {
    await host.resumePending({ harnesses: [harness] })
    await lifecycle.sweep(await readWorkers())
  }

  return {
    capacity,
    startWorker,
    freePlaces: freePlacesOf(readWorkers, capacity),
    takenInputIds,
    onPlaceFree: lifecycle.onPlaceFree,
    readWorkers,
    readFinishedWorkers,
    listWorkers,
    trackLiveWorkers,
    wakeWorker,
    finishWorker,
    updateWorker,
    messageWorker,
    answerApproval,
    answerWait: async (answer: AnswerWaitParams) => {
      return answerWorkerWait({ host, harness, readMessage }, answer)
    },
    stopWorker,
    lastReply: async (threadId: string) => {
      return readLastReply({ host, harness }, threadId)
    },
    cancelWorker: async (cancel: CancelWorkerParams) => {
      return cancelWorkerTask({ host, harness, lifecycle }, cancel)
    },
    recordIntervention: recordWorkerIntervention,
    recover
  }
}

export type Workers = ReturnType<typeof createWorkers>
