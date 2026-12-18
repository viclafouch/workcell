import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import type { HarnessRunContext, HarnessUser } from '@tanstack/ai-harness'
import type { IsStarter } from '#/host/allowed-senders.ts'
import {
  inLineRefusal,
  ORCHESTRATOR_TOOLS_TEXT,
  repositoryChoice,
  STARTER_RULE,
  WORKER_NEXT
} from '#/prompts/orchestrator.ts'
import { taskOutcomeSchema } from '#/session/metadata.ts'
import { WORKER_PHASES } from '#/workers/worker-phases.ts'
import {
  answerReplyOrWait,
  clippedText,
  openWaitsOf
} from '#/workers/worker-reply.ts'
import type { ViewWorkers } from '#/workers/worker-view-reader.ts'
import { workerViewSchema } from '#/workers/worker-view.ts'
import type { Workers } from '#/workers/workers.ts'
import { toolError, withToolErrors } from './tool-errors.ts'
import type { WaysIn } from './ways-in.ts'

export const LIST_WORKERS = 'list_workers'

export const START_WORKER = 'start_worker'

export const MESSAGE_WORKER = 'message_worker'

export const ANSWER_WORKER = 'answer_worker'

export const STOP_WORKER = 'stop_worker'

const FINISHED_SHOWN = 10

const REPORT_MAX = 600

export const WORKER_TOOL_NAMES = [
  LIST_WORKERS,
  START_WORKER,
  MESSAGE_WORKER,
  STOP_WORKER,
  ANSWER_WORKER
] as const

type WorkerToolsParams = {
  workers: Workers
  waysIn: WaysIn
  viewWorkers: ViewWorkers
  isStarter: IsStarter
  repositories: readonly string[]
}

type LiveWorkers = Awaited<ReturnType<Workers['listWorkers']>>

const workerSummarySchema = workerViewSchema.pick({
  name: true,
  repository: true,
  topic: true,
  subject: true,
  phase: true,
  command: true,
  spentUsd: true,
  budgetUsd: true,
  branch: true,
  pullRequest: true,
  waits: true,
  outcome: true,
  report: true
})

const workerHandleSchema = workerSummarySchema.pick({ name: true })

const liveSummarySchema = workerSummarySchema.omit({
  outcome: true,
  report: true
})

const liveWorkerSchema = liveSummarySchema.extend({ status: z.string() })

const finishedWorkerSchema = workerSummarySchema
  .pick({
    name: true,
    repository: true,
    topic: true,
    subject: true,
    spentUsd: true,
    budgetUsd: true,
    branch: true,
    pullRequest: true,
    report: true
  })
  .extend({
    outcome: taskOutcomeSchema
      .pick({ value: true, cause: true })
      .extend({ endedAt: z.iso.datetime() })
  })

const queuedTicketSchema = z.object({
  tracker: z.string(),
  key: z.string(),
  title: z.string(),
  url: z.string(),
  place: z.number(),
  blocker: z.string().optional(),
  startFailure: z.string().optional()
})

function instantOf(epochMilliseconds: number) {
  return Temporal.Instant.fromEpochMilliseconds(epochMilliseconds).toString()
}

function writeAnnotations(effect: {
  destructive: boolean
  idempotent: boolean
  openWorld: boolean
}) {
  return {
    readOnlyHint: false,
    destructiveHint: effect.destructive,
    idempotentHint: effect.idempotent,
    openWorldHint: effect.openWorld
  }
}

function busyLine(workers: LiveWorkers, subject: string | undefined) {
  const busy = workers.find((worker) => {
    return subject !== undefined && worker.subject === subject
  })

  return busy === undefined || subject === undefined
    ? ''
    : ` ${busy.name} already works on ${subject}: follow it in its thread.`
}

function starterOnlyRefusal(action: string, more = '') {
  return toolError(
    'not_allowed',
    `The user of this message may not ${action}. ${STARTER_RULE} Ask an allowed starter to do it.${more}`
  )
}

function requireStarter(
  isStarter: IsStarter,
  user: HarnessUser | undefined,
  action: string
): asserts user is HarnessUser {
  if (!isStarter(user)) {
    throw starterOnlyRefusal(action)
  }
}

function liveWorkerFinder(workers: Workers) {
  return async (name: string) => {
    const live = await workers.listWorkers()
    const worker = live.find((candidate) => {
      return candidate.name.toLowerCase() === name.toLowerCase()
    })

    if (worker === undefined) {
      const names = live.map((candidate) => {
        return candidate.name
      })

      throw toolError(
        'unknown_worker',
        names.length === 0
          ? `No live worker is named ${name}: no worker runs now.`
          : `No live worker is named ${name}. The live workers: ${names.join(', ')}.`
      )
    }

    return worker
  }
}

function listWorkersTool({
  workers,
  waysIn,
  viewWorkers,
  isStarter
}: WorkerToolsParams) {
  return toolDefinition({
    name: LIST_WORKERS,
    description: ORCHESTRATOR_TOOLS_TEXT.listWorkers,
    replay: 'safe',
    inputSchema: z.strictObject({}),
    outputSchema: z.object({
      liveCount: z.number(),
      workers: z.array(liveWorkerSchema),
      finished: z.array(finishedWorkerSchema),
      queue: z.array(queuedTicketSchema),
      freePlaces: z.number(),
      you: z.object({ isAllowedStarter: z.boolean() })
    }),
    metadata: {
      title: 'List the workers',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      }
    }
  }).server<HarnessRunContext>(async (_input, { context }) => {
    const views = await viewWorkers()
    const live = await Promise.all(
      views
        .filter(({ outcome }) => {
          return outcome === undefined
        })
        .map(async (view) => {
          return {
            ...liveSummarySchema.parse(view),
            waits: await openWaitsOf(view, workers.lastReply),
            status: WORKER_PHASES[view.phase].label
          }
        })
    )
    const finished = views
      .flatMap(({ outcome, ...view }) => {
        return outcome === undefined ? [] : [{ ...view, outcome }]
      })
      .toSorted((left, right) => {
        return right.outcome.changedAt - left.outcome.changedAt
      })
      .slice(0, FINISHED_SHOWN)
      .map(({ outcome, ...view }) => {
        return {
          ...finishedWorkerSchema.omit({ outcome: true }).parse(view),
          report:
            view.report === undefined
              ? undefined
              : clippedText(view.report, REPORT_MAX),
          outcome: {
            value: outcome.value,
            cause: outcome.cause,
            endedAt: instantOf(outcome.changedAt)
          }
        }
      })
    const placesTaken = new Map<string, number>()
    const queue = waysIn.queued().map(({ tracker, ticket }) => {
      const place = (placesTaken.get(tracker) ?? 0) + 1
      placesTaken.set(tracker, place)

      return {
        tracker,
        key: ticket.key,
        title: ticket.title,
        url: ticket.url,
        place,
        blocker: ticket.blocker,
        startFailure: ticket.startFailure
      }
    })

    return {
      liveCount: live.length,
      workers: live,
      finished,
      queue,
      freePlaces: await workers.freePlaces(),
      you: { isAllowedStarter: isStarter(context.run.user) }
    }
  })
}

function startWorkerTool({
  workers,
  waysIn,
  viewWorkers,
  isStarter,
  repositories
}: WorkerToolsParams) {
  return toolDefinition({
    name: START_WORKER,
    description: ORCHESTRATOR_TOOLS_TEXT.startWorker,
    replay: 'safe',
    inputSchema: z.strictObject({
      repository: z.string().describe(repositoryChoice(repositories)),
      task: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.task),
      subject: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.subject)
    }),
    outputSchema: z.object({
      worker: workerHandleSchema.extend({
        repository: z.string(),
        subject: z.string().optional()
      }),
      isNew: z.boolean(),
      budgetUsd: z.number().optional(),
      next: z.string()
    }),
    metadata: {
      title: 'Start a worker',
      annotations: writeAnnotations({
        destructive: false,
        idempotent: true,
        openWorld: true
      })
    }
  }).server<HarnessRunContext>(
    async ({ repository, task, subject }, { context, toolCallId }) => {
      const starter = context.run.user

      if (!isStarter(starter)) {
        throw starterOnlyRefusal(
          'start work',
          busyLine(await workers.listWorkers(), subject)
        )
      }

      const queued = waysIn.queued()
      const inLine = queued.find(({ ticket }) => {
        return ticket.key === subject
      })

      if (inLine !== undefined) {
        throw toolError('in_queue', inLineRefusal(subject, inLine.tracker))
      }

      const { threadId, name, isNew } = await withToolErrors(() => {
        return workers.startWorker({
          starter,
          repository,
          task,
          subject,
          originThreadId: context.run.threadId,
          inputId: context.run.idempotencyKey('start_worker', toolCallId)
        })
      })
      const views = await viewWorkers()
      const view = views.find((candidate) => {
        return candidate.threadId === threadId
      })

      return {
        worker: { name, repository, subject },
        isNew,
        budgetUsd: view?.budgetUsd,
        next: WORKER_NEXT.started(name)
      }
    }
  )
}

function messageWorkerTool({ workers, isStarter }: WorkerToolsParams) {
  const liveWorkerNamed = liveWorkerFinder(workers)

  return toolDefinition({
    name: MESSAGE_WORKER,
    description: ORCHESTRATOR_TOOLS_TEXT.messageWorker,
    replay: 'safe',
    inputSchema: z.strictObject({
      name: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.name),
      message: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.message)
    }),
    outputSchema: z.object({ worker: workerHandleSchema, next: z.string() }),
    metadata: {
      title: 'Message a worker',
      annotations: writeAnnotations({
        destructive: false,
        idempotent: false,
        openWorld: true
      })
    }
  }).server<HarnessRunContext>(
    async ({ name, message }, { context, toolCallId }) => {
      const sender = context.run.user
      requireStarter(isStarter, sender, 'steer a worker')
      const worker = await liveWorkerNamed(name)
      await workers.messageWorker({
        threadId: worker.threadId,
        sender,
        inputId: context.run.idempotencyKey('message_worker', toolCallId),
        message
      })

      return {
        worker: { name: worker.name },
        next: WORKER_NEXT.messaged(worker.name)
      }
    }
  )
}

function stopWorkerTool({ workers, isStarter }: WorkerToolsParams) {
  const liveWorkerNamed = liveWorkerFinder(workers)

  return toolDefinition({
    name: STOP_WORKER,
    description: ORCHESTRATOR_TOOLS_TEXT.stopWorker,
    inputSchema: z.strictObject({
      name: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.name)
    }),
    outputSchema: z.object({
      worker: workerHandleSchema,
      stopped: z.boolean(),
      next: z.string()
    }),
    metadata: {
      title: 'Stop a worker',
      annotations: writeAnnotations({
        destructive: false,
        idempotent: true,
        openWorld: false
      })
    }
  }).server<HarnessRunContext>(async ({ name }, { context }) => {
    const { user } = context.run
    requireStarter(isStarter, user, 'stop a worker')
    const worker = await liveWorkerNamed(name)
    const stopped = await workers.stopWorker({
      threadId: worker.threadId,
      user
    })

    return {
      worker: { name: worker.name },
      stopped,
      next: stopped
        ? WORKER_NEXT.stopped(worker.name)
        : WORKER_NEXT.notRunning(worker.name)
    }
  })
}

function answerWorkerTool({
  workers,
  viewWorkers,
  isStarter
}: WorkerToolsParams) {
  const liveWorkerNamed = liveWorkerFinder(workers)

  return toolDefinition({
    name: ANSWER_WORKER,
    description: ORCHESTRATOR_TOOLS_TEXT.answerWorker,
    inputSchema: z.strictObject({
      name: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.name),
      waitId: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.waitId),
      answer: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.answer)
    }),
    outputSchema: z.object({
      worker: workerHandleSchema,
      answered: z.boolean(),
      next: z.string()
    }),
    metadata: {
      title: 'Answer a worker',
      annotations: writeAnnotations({
        destructive: true,
        idempotent: true,
        openWorld: true
      })
    }
  }).server<HarnessRunContext>(
    async ({ name, waitId, answer }, { context, toolCallId }) => {
      const { user } = context.run
      requireStarter(isStarter, user, 'answer a worker')
      const worker = await liveWorkerNamed(name)
      const views = await viewWorkers()
      const view = views.find(({ threadId }) => {
        return threadId === worker.threadId
      })
      const waits =
        view === undefined ? [] : await openWaitsOf(view, workers.lastReply)
      const waitIds = waits.map((wait) => {
        return wait.waitId
      })

      if (!waitIds.includes(waitId)) {
        throw toolError(
          'unknown_wait',
          waitIds.length === 0
            ? `${worker.name} has no open wait: it waits for nobody now.`
            : `${worker.name} has no open wait ${waitId}. Its open waits: ${waitIds.join(', ')}.`
        )
      }

      const answered = await withToolErrors(() => {
        return answerReplyOrWait({
          workers,
          threadId: worker.threadId,
          waitId,
          person: user,
          answer,
          inputId: context.run.idempotencyKey('answer_worker', toolCallId)
        })
      })

      return {
        worker: { name: worker.name },
        answered,
        next: answered
          ? WORKER_NEXT.answered(worker.name)
          : WORKER_NEXT.notAnswered(worker.name)
      }
    }
  )
}

export function workerTools(params: WorkerToolsParams) {
  return [
    listWorkersTool(params),
    startWorkerTool(params),
    messageWorkerTool(params),
    stopWorkerTool(params),
    answerWorkerTool(params)
  ]
}
