import type { Tracer } from '@opentelemetry/api'
import type { ChatMiddleware } from '@tanstack/ai'
import {
  definePlugin,
  durableTool,
  PermissionRules,
  type HarnessHost
} from '@tanstack/ai-harness'
import type { TaskBudget } from '#/budget/spending.ts'
import { createSignal } from '#/host/signal.ts'
import { workerMetadataSchema } from '#/session/metadata.ts'
import type { NamedWorker, WorkerLogger } from '#/workers/named-worker.ts'
import { createPersonTurn } from '#/workers/people/person-turn.ts'
import type {
  ListedSandboxProvider,
  RepositorySandboxes
} from '#/workers/sandbox/repository-sandboxes.ts'
import { SandboxSetupBlocked } from '#/workers/sandbox/sandbox-setup.ts'
import {
  destroyOwnedSandboxes,
  sandboxKeysOf
} from '#/workers/sandbox/stop-sandboxes.ts'
import type { WorkerSandbox } from '#/workers/sandbox/worker-sandbox.ts'
import { blockedSetupEnd, finishSteps, type WorkerEnd } from './finish-steps.ts'
import {
  FINISH_TASK,
  FinishRefusals,
  finishTaskDefinition,
  refuseFinish,
  successWithAPullRequest
} from './finish-task.ts'
import { createIdleTimers } from './idle-timers.ts'
import {
  branchOfTask,
  cloneHistoryOf,
  TaskFacts,
  workerPrompts
} from './task-facts.ts'
import { turnLogs } from './turn-logs.ts'
import { createTurnQueue } from './turn-queue.ts'
import { createWorkerTurn } from './worker-turn.ts'

const MS_PER_MINUTE = 60_000

const IDLE_SANDBOX_MINUTES = 30

const IDLE_SANDBOX_MS = IDLE_SANDBOX_MINUTES * MS_PER_MINUTE

const LIFECYCLE_PLUGIN = 'workcell/worker-lifecycle'

type CreateWorkerLifecycleParams = {
  host: HarnessHost
  sandboxes: RepositorySandboxes
  sandboxProvider: ListedSandboxProvider
  sharedSandboxKeys: readonly string[]
  workerSandbox: Pick<WorkerSandbox, 'rebind' | 'save' | 'forget'>
  logger: WorkerLogger
  secretValues: readonly string[]
  maxRunningTurns: number
  budget: TaskBudget
  tracer: Tracer
  idleSandboxMs?: number
}

type SweptWorker = NamedWorker & { updatedAt: number }

const stopOnCancelledAnswers: ChatMiddleware = {
  name: 'workcell/worker-stop-on-cancelled-answers',
  onInterruptResolution: (_ctx, resolutions) => {
    const answers = resolutions.all()
    const isStopped =
      answers.length > 0 &&
      answers.every(({ status }) => {
        return status === 'cancelled'
      })

    return isStopped ? { toolResume: 'stop' } : undefined
  }
}

export function createWorkerLifecycle({
  host,
  sandboxes,
  sandboxProvider,
  sharedSandboxKeys,
  workerSandbox,
  logger,
  secretValues,
  maxRunningTurns,
  budget,
  tracer,
  idleSandboxMs = IDLE_SANDBOX_MS
}: CreateWorkerLifecycleParams) {
  const turnQueue = createTurnQueue(maxRunningTurns)
  const places = createSignal()

  const logOf = ({ threadId, name }: NamedWorker) => {
    return logger.child({ module: 'agents', threadId, name })
  }

  const destroySandboxOf = async (worker: NamedWorker) => {
    const destroyed = await destroyOwnedSandboxes({
      sandboxes,
      sandboxProvider,
      threadId: worker.threadId
    })

    if (destroyed > 0) {
      logOf(worker).info({}, 'worker sandbox destroyed')
    }
  }

  const idleTimers = createIdleTimers(async (worker) => {
    try {
      await destroySandboxOf(worker)
    } catch (error) {
      logOf(worker).error({ error }, 'idle sandbox not destroyed')
    }
  })

  const stepsOf = (end: WorkerEnd) => {
    return finishSteps({
      ...end,
      ...budget,
      tracer,
      log: logOf(end.worker),
      destroySandbox: async () => {
        await idleTimers.stop(end.worker.threadId)
        await destroySandboxOf(end.worker)
      },
      workerSandbox,
      host,
      freePlace: places.tell
    })
  }

  const finish = async (end: WorkerEnd) => {
    await Array.fromAsync(stepsOf(end), async ({ run }) => {
      await run()
    })
  }

  const plugin = definePlugin({
    name: LIFECYCLE_PLUGIN,
    metadataSchema: workerMetadataSchema,
    setup: (setupContext) => {
      const personTurn = createPersonTurn()
      const workerTurn = createWorkerTurn({
        session: setupContext.session,
        turnQueue,
        saveSandbox: workerSandbox.save,
        logOf,
        onIdle: (worker) => {
          idleTimers.start(worker, idleSandboxMs)
        }
      })

      const finishTask = durableTool(
        finishTaskDefinition,
        async ({ report, outcome, cause }, { step }) => {
          const personRefusal = personTurn.finishRefusal(outcome)

          if (personRefusal !== undefined) {
            throw new Error(personRefusal)
          }

          await workerTurn.saveChanges()
          await refuseFinish(setupContext, outcome)
          const steps = stepsOf({
            worker: workerTurn.worker(),
            report,
            outcome: personTurn.withTheirWords({ value: outcome, cause }),
            endedBy: personTurn.sender(),
            spending: setupContext.session.snapshot(),
            updateIndexEntry: async (update) => {
              return setupContext.session.updateIndexEntry(update)
            }
          })

          await Array.fromAsync(steps, async ({ name, run }) => {
            await step.do(name, async () => {
              await run()

              return true
            })
          })

          return 'The task is finished.'
        }
      )

      return {
        onTurnStart: async (turn) => {
          personTurn.start(turn)
          await idleTimers.stop(setupContext.session.threadId)
          await workerTurn.readMetadata()
          await workerSandbox.rebind(turn.run)
        },
        prompts: workerPrompts(() => {
          return {
            metadata: workerTurn.metadata(),
            facts: setupContext.collect(TaskFacts)
          }
        }),
        middleware: [
          turnLogs(() => {
            return logOf(workerTurn.worker())
          }, secretValues),
          workerTurn.slots,
          personTurn.answers,
          stopOnCancelledAnswers
        ],
        tools: [finishTask],
        contribute: [
          TaskFacts.item(branchOfTask),
          TaskFacts.item(cloneHistoryOf(sandboxes)),
          FinishRefusals.item(successWithAPullRequest),
          SandboxSetupBlocked.item(async (failure) => {
            await finish(await blockedSetupEnd(setupContext.session, failure))
          }),
          PermissionRules.item({
            tool: FINISH_TASK,
            decision: 'allow',
            kind: 'execute'
          })
        ]
      }
    }
  })

  const sweep = async (liveWorkers: SweptWorker[]) => {
    const workersByKey = new Map<string, SweptWorker>(
      liveWorkers.flatMap((worker) => {
        return sandboxKeysOf(sandboxes, worker.threadId).map((key) => {
          return [key, worker]
        })
      })
    )
    const listed = await sandboxProvider.list()
    const workerSandboxes = listed.filter(({ key }) => {
      return !sharedSandboxKeys.includes(key)
    })
    await Promise.all(
      workerSandboxes.map(async ({ id, key }) => {
        const worker = workersByKey.get(key)

        if (worker !== undefined && turnQueue.isBusy(worker.threadId)) {
          return
        }

        if (worker === undefined) {
          await sandboxProvider.destroy({ id })
          logger
            .child({ module: 'agents' })
            .info({ sandboxId: id }, 'orphan sandbox destroyed')

          return
        }

        const idleMs =
          Temporal.Now.instant().epochMilliseconds - worker.updatedAt

        if (idleMs >= idleSandboxMs) {
          await destroySandboxOf(worker)

          return
        }

        idleTimers.start(worker, idleSandboxMs - idleMs)
      })
    )
    await sandboxProvider.prune?.()
  }

  return {
    plugin,
    finish,
    isQueued: turnQueue.isQueued,
    onQueueChange: turnQueue.onQueueChange,
    onPlaceFree: places.listen,
    sweep,
    stopIdleTimers: idleTimers.stopAll
  }
}

export type WorkerLifecycle = ReturnType<typeof createWorkerLifecycle>
