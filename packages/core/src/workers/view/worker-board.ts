import { setTimeout } from 'node:timers/promises'
import type { HarnessHost, HostEvent } from '@tanstack/ai-harness'
import { createCollection, type Collection } from '@tanstack/db'
import { AsyncQueuer, AsyncRetryer } from '@tanstack/pacer'
import { applyRowsChange, withoutVirtualProps } from '#/live/live-rows.ts'
import type { WorkerHarness } from '#/workers/harness.ts'
import type { WorkerLogger } from '#/workers/named-worker.ts'
import type { WorkerSandbox } from '#/workers/sandbox/worker-sandbox.ts'
import type { WorkerLifecycle } from '#/workers/turn/lifecycle.ts'
import type { WorkerActivity } from './worker-activity.ts'
import {
  finishedWindowStart,
  type WorkerViewReader
} from './worker-view-reader.ts'
import { withTurnActivity, type WorkerView } from './worker-view.ts'

const FIRST_RETRY_WAIT_MS = 1000

const LONGEST_RETRY_WAIT_MS = 10_000

const WINDOW_SWEEP_MS = 3_600_000

type BoardRead =
  | { type: 'every-worker' }
  | { type: 'one-worker'; threadId: string }

type OpenWorkerBoardParams = {
  host: HarnessHost
  harness: WorkerHarness
  workerView: Pick<WorkerViewReader, 'viewWorkers' | 'viewWorker'>
  activity: Pick<WorkerActivity, 'activityOf' | 'onChange'>
  lifecycle: Pick<WorkerLifecycle, 'onQueueChange'>
  workerSandbox: Pick<WorkerSandbox, 'onSetupChange'>
  finishedTaskDays: number
  logger: WorkerLogger
}

export type WorkerSources = Pick<
  OpenWorkerBoardParams,
  | 'host'
  | 'harness'
  | 'finishedTaskDays'
  | 'lifecycle'
  | 'activity'
  | 'workerSandbox'
>

export function openWorkerBoard({
  host,
  harness,
  workerView: { viewWorkers, viewWorker },
  activity,
  lifecycle,
  workerSandbox,
  finishedTaskDays,
  logger
}: OpenWorkerBoardParams) {
  const log = logger.child({ module: 'board' })

  const isPastTheWindow = ({ outcome }: WorkerView) => {
    return (
      outcome !== undefined &&
      outcome.changedAt <
        finishedWindowStart(finishedTaskDays).epochMilliseconds
    )
  }

  return createCollection<WorkerView, string>({
    id: 'workcell/workers',
    getKey: ({ threadId }) => {
      return threadId
    },
    startSync: true,
    gcTime: 0,
    sync: {
      rowUpdateMode: 'full',
      sync: (params) => {
        const { collection } = params
        const stop = new AbortController()
        const pendingThreads = new Set<string>()
        const spentBeforeTheTurn = new Map<string, number>()
        let isReady = false

        const withLiveSpend = (view: WorkerView) => {
          const turnActivity = activity.activityOf(view.threadId)

          if (turnActivity === undefined) {
            spentBeforeTheTurn.delete(view.threadId)

            return view
          }

          const spentBefore =
            spentBeforeTheTurn.get(view.threadId) ??
            view.spentUsd - (view.turnUsd ?? 0)
          spentBeforeTheTurn.set(view.threadId, spentBefore)

          return {
            ...withTurnActivity(view, turnActivity),
            spentUsd: spentBefore + turnActivity.turnUsd
          }
        }

        const showEveryWorker = async () => {
          const views = await new AsyncRetryer(viewWorkers, {
            maxAttempts: Infinity,
            baseWait: FIRST_RETRY_WAIT_MS,
            maxWait: LONGEST_RETRY_WAIT_MS,
            onError: (error) => {
              log.error({ error }, 'board not read, the host reads it again')
            }
          }).execute()

          if (views === undefined) {
            return
          }

          applyRowsChange(params, {
            type: 'snapshot',
            rows: views
              .filter((view) => {
                return !isPastTheWindow(view)
              })
              .map(withLiveSpend)
          })
          isReady = true
        }

        const showOneWorker = async (threadId: string) => {
          pendingThreads.delete(threadId)
          const view = await viewWorker(threadId)

          applyRowsChange(
            params,
            view === null || isPastTheWindow(view)
              ? { type: 'delete', key: threadId }
              : { type: 'upsert', row: withLiveSpend(view) }
          )
        }

        const dropRowsPastTheWindow = () => {
          for (const { threadId } of collection.toArray.filter(
            isPastTheWindow
          )) {
            applyRowsChange(params, { type: 'delete', key: threadId })
          }
        }

        const reads = new AsyncQueuer<BoardRead>(
          async (read) => {
            try {
              await (read.type === 'every-worker'
                ? showEveryWorker()
                : showOneWorker(read.threadId))
            } catch (error) {
              log.error(
                { error, read },
                'board not updated: the host reads every worker again'
              )

              if (read.type === 'one-worker') {
                reads.addItem({ type: 'every-worker' })
              }
            }
          },
          { concurrency: 1 }
        )

        const readOneWorker = (threadId: string) => {
          if (!pendingThreads.has(threadId)) {
            pendingThreads.add(threadId)
            reads.addItem({ type: 'one-worker', threadId })
          }
        }

        const follow = (event: HostEvent) => {
          if (
            event.type === 'session' &&
            event.entry.harness === harness.name
          ) {
            readOneWorker(event.threadId)
          }

          if (
            (event.type === 'status' || event.type === 'session-deleted') &&
            (!isReady || collection.has(event.threadId))
          ) {
            readOneWorker(event.threadId)
          }
        }

        const followHostEvents = async () => {
          if (stop.signal.aborted) {
            return
          }

          const events = host.events({ signal: stop.signal })
          reads.addItem({ type: 'every-worker' })

          try {
            for await (const event of events) {
              follow(event)
            }
          } catch (error) {
            if (!stop.signal.aborted) {
              log.error({ error }, 'board stopped following the host')
            }
          }

          await setTimeout(FIRST_RETRY_WAIT_MS, null, {
            signal: stop.signal
          }).catch(() => {
            return null
          })
          void followHostEvents()
        }

        const showTurnActivity = (threadId: string) => {
          const view = collection.get(threadId)

          if (view === undefined) {
            return
          }

          if (activity.activityOf(threadId) === undefined) {
            readOneWorker(threadId)

            return
          }

          applyRowsChange(params, { type: 'upsert', row: withLiveSpend(view) })
        }

        const stopFollowingActivity = activity.onChange(showTurnActivity)
        const stopFollowingQueue = lifecycle.onQueueChange(readOneWorker)
        const stopFollowingSetup = workerSandbox.onSetupChange(readOneWorker)
        const windowSweep = setInterval(dropRowsPastTheWindow, WINDOW_SWEEP_MS)
        windowSweep.unref()
        void followHostEvents()

        return () => {
          clearInterval(windowSweep)
          stopFollowingActivity()
          stopFollowingQueue()
          stopFollowingSetup()
          stop.abort()
          reads.stop()
          reads.clear()
        }
      }
    }
  })
}

export type WorkerBoard = Pick<
  Collection<WorkerView, string>,
  'subscribeChanges' | 'toArray' | 'toArrayWhenReady'
>

export function boardReader(board: Pick<WorkerBoard, 'toArrayWhenReady'>) {
  return async () => {
    const rows = await board.toArrayWhenReady()

    return rows.map(withoutVirtualProps)
  }
}
