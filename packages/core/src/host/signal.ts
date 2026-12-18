export function createSignal<Values extends readonly unknown[] = []>() {
  const listeners = new Set<(...values: Values) => void>()

  return {
    tell: (...values: Values) => {
      for (const listener of listeners) {
        listener(...values)
      }
    },
    listen: (listener: (...values: Values) => void) => {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    }
  }
}
