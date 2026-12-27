import { setInterval } from 'node:timers/promises'

export function startLoop(loop: (signal: AbortSignal) => Promise<void>) {
  const stop = new AbortController()
  const running = loop(stop.signal)

  return {
    [Symbol.asyncDispose]: async () => {
      stop.abort()
      await running
    }
  }
}

export function startPasses(intervalMs: number, pass: () => Promise<void>) {
  return startLoop(async (signal) => {
    await pass()

    try {
      for await (const nextPass of setInterval(intervalMs, pass, { signal })) {
        await nextPass()
      }
    } catch (error) {
      if (!signal.aborted) {
        throw error
      }
    }
  })
}
