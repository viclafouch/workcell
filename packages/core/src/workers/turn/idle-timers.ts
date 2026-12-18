import type { NamedWorker } from '#/workers/named-worker.ts'

export function createIdleTimers(
  destroyIdleSandbox: (worker: NamedWorker) => Promise<void>
) {
  const timers = new Map<string, NodeJS.Timeout>()
  const destroys = new Map<string, Promise<void>>()

  const clear = (threadId: string) => {
    clearTimeout(timers.get(threadId))
    timers.delete(threadId)
  }

  const destroyOnce = async (worker: NamedWorker) => {
    try {
      await destroyIdleSandbox(worker)
    } finally {
      destroys.delete(worker.threadId)
    }
  }

  const start = (worker: NamedWorker, delayMs: number) => {
    clear(worker.threadId)
    const timer = setTimeout(() => {
      timers.delete(worker.threadId)
      destroys.set(worker.threadId, destroyOnce(worker))
    }, delayMs)
    timer.unref()
    timers.set(worker.threadId, timer)
  }

  const stop = async (threadId: string) => {
    clear(threadId)
    await destroys.get(threadId)
  }

  const stopAll = async () => {
    for (const threadId of timers.keys()) {
      clear(threadId)
    }

    await Promise.all(destroys.values())
  }

  return { start, stop, stopAll }
}
