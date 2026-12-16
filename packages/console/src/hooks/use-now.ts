import React from 'react'

const TICK_MS = { minute: 60_000, second: 1000 } as const

export type NowUnit = keyof typeof TICK_MS

const createClock = (tickMs: number) => {
  const listeners = new Set<() => void>()
  let now = Date.now()
  let timer: ReturnType<typeof setTimeout> | null = null

  const tickAtNextUnit = () => {
    timer = setTimeout(
      () => {
        now = Date.now()

        for (const listener of listeners) {
          listener()
        }

        tickAtNextUnit()
      },
      tickMs - (Date.now() % tickMs)
    )
  }

  const subscribe = (listener: () => void) => {
    if (listeners.size === 0) {
      now = Date.now()
      tickAtNextUnit()
    }

    listeners.add(listener)

    return () => {
      listeners.delete(listener)

      if (listeners.size === 0 && timer !== null) {
        clearTimeout(timer)
        timer = null
      }
    }
  }

  const readNow = () => {
    return now
  }

  return { subscribe, readNow }
}

const clocks = {
  minute: createClock(TICK_MS.minute),
  second: createClock(TICK_MS.second)
} as const satisfies Record<NowUnit, ReturnType<typeof createClock>>

export const useNow = (unit: NowUnit = 'minute') => {
  const { subscribe, readNow } = clocks[unit]

  return React.useSyncExternalStore(subscribe, readNow, readNow)
}
