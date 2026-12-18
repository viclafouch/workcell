import { HOST_USER } from '#/host/access.ts'
import { hostInputId } from '#/inputs/host-input.ts'
import type { MessageReader } from '#/inputs/message-files.ts'
import {
  recordIntervention,
  type RecordInterventionParams
} from '#/workers/people/interventions.ts'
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
} from '#/workers/people/person-inputs.ts'
import { readLastReply } from '#/workers/people/worker-reply.ts'
import {
  createWorkerStarter,
  type StartWorkerOptions
} from '#/workers/start/start-worker.ts'
import type { WorkerLifecycle } from '#/workers/turn/lifecycle.ts'
import {
  trackWorkerChanges,
  type OnWorkerChange
} from '#/workers/view/live-workers.ts'
import type {
  CancelWorkerParams,
  UpdateWorkerParams,
  WakeWorkerParams,
  WorkerFinish
} from '#/workers/worker-params.ts'
import { cancelWorkerTask, finishIdleWorker } from './finish-worker.ts'
import { createWorkerRegistry } from './worker-registry.ts'

type CreateWorkersParams = StartWorkerOptions & {
  lifecycle: WorkerLifecycle
  readMessage: MessageReader
}

export function createWorkers({
  lifecycle,
  readMessage,
  ...options
}: CreateWorkersParams) {
  const { host, harness, logger, capacity } = options
  const registry = createWorkerRegistry({ host, harness })
  const { readWorkers, readFinishedWorkers, takenInputIds } = registry
  const startWorker = createWorkerStarter({ ...options, registry })

  const trackLiveWorkers = (onChange: OnWorkerChange = () => {}) => {
    return trackWorkerChanges({
      host,
      harness,
      lifecycle,
      logger,
      readWorkers,
      onChange
    })
  }

  const freePlaces = async () => {
    const workers = await readWorkers()

    return Math.max(capacity - workers.length, 0)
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
    freePlaces,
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
