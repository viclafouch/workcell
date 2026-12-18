import type { StateAdapter } from 'chat'

const KEPT_MS = 604_800_000

export function createFinishedWork(stateOf: () => StateAdapter) {
  const finished = new Set<string>()
  const running = new Set<string>()

  return {
    runOnce: async (key: string, work: () => Promise<void>) => {
      if (finished.has(key) || running.has(key)) {
        return
      }

      running.add(key)

      try {
        const state = stateOf()

        if ((await state.get(key)) === null) {
          await work()
          await state.set(key, true, KEPT_MS)
        }

        finished.add(key)
      } finally {
        running.delete(key)
      }
    }
  }
}
