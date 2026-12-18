import { defineLogStore, type LogStore } from '@tanstack/ai-persistence'
import type { LogStoreOptions } from './log-context.ts'
import { inputLaneMethods } from './log-inputs.ts'
import { createLogListeners } from './log-listeners.ts'
import { ownershipMethods } from './log-ownership.ts'
import { recordMethods } from './log-records.ts'
import { snapshotMethods } from './log-snapshots.ts'

export function createPostgresLogStore(options: LogStoreOptions): LogStore {
  const listeners = createLogListeners(options.database)
  const context = { ...options, listeners }

  return defineLogStore({
    ...recordMethods(context),
    subscribe: listeners.subscribe,
    ...ownershipMethods(context),
    ...inputLaneMethods(context),
    ...snapshotMethods(context)
  })
}
