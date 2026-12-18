import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import type { HarnessRunContext } from '@tanstack/ai-harness'
import {
  inLineRefusal,
  ORCHESTRATOR_TOOLS_TEXT,
  repositoryChoice,
  WORKER_NEXT
} from '#/prompts/orchestrator.ts'
import {
  answerReplyOrWait,
  openWaitsOf
} from '#/workers/people/worker-reply.ts'
import { listWorkersTool } from './list-workers-tool.ts'
import { toolError, withToolErrors } from './tool-errors.ts'
import {
  ANSWER_WORKER,
  MESSAGE_WORKER,
  START_WORKER,
  STOP_WORKER
} from './worker-tool-names.ts'
import {
  busyLine,
  liveWorkerFinder,
  requireStarter,
  starterOnlyRefusal,
  workerHandleSchema,
  writeAnnotations,
  type WorkerToolsParams
} from './worker-tool-shared.ts'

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
