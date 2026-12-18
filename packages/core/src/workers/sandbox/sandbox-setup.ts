import {
  createExtensionPoint,
  createPluginEvent,
  definePlugin
} from '@tanstack/ai-harness'
import { createSignal } from '#/host/signal.ts'
import {
  NO_SETUP,
  runningSetupStepOf,
  SANDBOX_SETUP_PLUGIN,
  type RecordSetup,
  type SandboxSetupFailure,
  type SandboxSetupState,
  type SetupChange
} from './setup-state.ts'

export const WorkerSandboxSetup = createPluginEvent<SandboxSetupState>(
  'workcell/worker-sandbox:setup'
)

export const SandboxSetupBlocked = createExtensionPoint<
  (failure: SandboxSetupFailure) => Promise<void>
>('workcell/sandbox-setup-blocked')

type EndBlockedSetup = (failure: SandboxSetupFailure) => Promise<void>

type SetupSession = {
  record: RecordSetup
  current: () => SandboxSetupState
  settled: () => Promise<SandboxSetupState>
  endBlocked: EndBlockedSetup
}

function setupPlugin(
  sessions: Map<string, SetupSession>,
  tellChange: (threadId: string) => void
) {
  return definePlugin({
    name: SANDBOX_SETUP_PLUGIN,
    setup: async (setupContext) => {
      const { threadId } = setupContext.session
      const state = setupContext.state(NO_SETUP)
      let current = await state.get()
      let written = Promise.resolve(current)

      const write = async (change: SetupChange) => {
        try {
          current = await state.update(change)
          setupContext.emit(WorkerSandboxSetup, current)

          tellChange(threadId)
        } catch (error) {
          setupContext.logger.warn('sandbox setup step not kept', { error })
        }

        return current
      }

      const session: SetupSession = {
        record: (change) => {
          written = write(change)

          return written
        },
        current: () => {
          return current
        },
        settled: () => {
          return written
        },
        endBlocked: async (failure) => {
          await Promise.all(
            setupContext.collect(SandboxSetupBlocked).map((endBlocked) => {
              return endBlocked(failure)
            })
          )
        }
      }
      await setupContext.resources.acquire(
        () => {
          sessions.set(threadId, session)
        },
        () => {
          if (sessions.get(threadId) === session) {
            sessions.delete(threadId)
          }
        }
      )

      return {}
    }
  })
}

export function createSetupSessions() {
  const sessions = new Map<string, SetupSession>()
  const changes = createSignal<[threadId: string]>()

  const runningStepOf = (threadId: string) => {
    return runningSetupStepOf(sessions.get(threadId)?.current())
  }

  return {
    plugin: setupPlugin(sessions, changes.tell),
    runningStepOf,
    onSetupChange: changes.listen,
    isInSetup: (threadId: string) => {
      return runningStepOf(threadId) !== undefined
    },
    recordOf: (threadId: string): RecordSetup => {
      return async (change) => {
        const session = sessions.get(threadId)

        return session === undefined ? change(NO_SETUP) : session.record(change)
      }
    },
    endBlocked: async (threadId: string) => {
      const session = sessions.get(threadId)
      const setup = await session?.settled()

      if (setup?.failure !== undefined) {
        await session?.endBlocked(setup.failure)
      }
    }
  }
}
