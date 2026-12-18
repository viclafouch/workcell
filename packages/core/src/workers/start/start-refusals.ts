import type { ListedWorker } from '#/workers/view/live-workers.ts'
import type { WorkerTask } from './worker-task.ts'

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

export function refuseSecondWorker(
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

export function refuseWithoutPlace(workers: ListedWorker[], capacity: number) {
  if (workers.length >= capacity) {
    throw new NoFreePlaceError(
      capacity,
      workers.map(({ name }) => {
        return name
      })
    )
  }
}
