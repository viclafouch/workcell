import type { IntakeWorkers } from '#/tracker/ticket-intake.ts'
import { NoFreePlaceError } from '#/workers/start/start-refusals.ts'
import type { WorkerTask } from '#/workers/start/worker-task.ts'

type IntakeWorkersParams = {
  capacity?: number
  onStart?: (task: WorkerTask) => void
}

export function openIntakeWorkers({
  capacity = Infinity,
  onStart = () => {}
}: IntakeWorkersParams = {}) {
  const live = new Map<string, string>()
  const taken = new Set<string>()
  const started: WorkerTask[] = []
  const listeners = new Set<() => void>()

  const workers: IntakeWorkers = {
    startWorker: async (task) => {
      const { subject = '', inputId = '' } = task

      if (taken.has(inputId)) {
        return { name: subject, isNew: false }
      }

      if (live.size >= capacity) {
        throw new NoFreePlaceError(capacity, [...live.values()])
      }

      live.set(inputId, subject)
      taken.add(inputId)
      started.push(task)
      onStart(task)

      return { name: subject, isNew: true }
    },
    freePlaces: async () => {
      return capacity - live.size
    },
    takenInputIds: async () => {
      return new Set(taken)
    },
    onPlaceFree: (listener) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    }
  }

  return {
    workers,
    started,
    live: () => {
      return [...live.values()]
    },
    finish: (inputId: string) => {
      live.delete(inputId)

      for (const listener of listeners) {
        listener()
      }
    }
  }
}

export function recordIntakeLines() {
  const lines: string[] = []
  const record = (
    { error, ...details }: Record<string, unknown>,
    message: string
  ) => {
    const reason = Error.isError(error) ? ` ${error.message}` : ''
    lines.push(`${message} ${JSON.stringify(details)}${reason}`)
  }

  return { lines, logger: { info: record, error: record } }
}
