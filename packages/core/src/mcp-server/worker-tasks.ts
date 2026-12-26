import { z } from 'zod'
import {
  ProtocolError,
  ProtocolErrorCode,
  type CallToolResult,
  type InputResponse,
  type ServerContext,
  type ServerExtension,
  type ServerExtensionContext
} from '@modelcontextprotocol/server'
import {
  declaresTasksExtension,
  TasksExtension,
  type DetailedTask,
  type TaskAccess,
  type TaskInputRequests,
  type TaskStore
} from '@modelcontextprotocol/server/ext/tasks'
import type { HarnessUser } from '@tanstack/ai-harness'
import type { HarnessMcpCaller } from '@tanstack/ai-mcp/harness'
import {
  ANSWER_WORKER,
  START_WORKER,
  STOP_WORKER
} from '#/orchestrator/worker-tool-names.ts'
import { cancelIdOf } from '#/workers/finish-worker.ts'
import {
  answerReplyOrWait,
  openWaitsOf
} from '#/workers/people/worker-reply.ts'
import type { ListedWorker } from '#/workers/view/live-workers.ts'
import type { ViewWorkers } from '#/workers/view/worker-view-reader.ts'
import type { WorkerView } from '#/workers/view/worker-view.ts'
import type { Workers } from '#/workers/workers.ts'

const POLL_INTERVAL_MS = 5000

const startedWorkerSchema = z.object({
  isError: z.literal(false).optional(),
  structuredContent: z.object({ worker: z.object({ name: z.string() }) })
})

const elicitedAnswerSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('accept'),
    content: z.object({ answer: z.string() })
  }),
  z.object({ action: z.enum(['decline', 'cancel']) })
])

type WorkerTaskStoreParams = {
  workers: Pick<
    Workers,
    | 'readWorkers'
    | 'listWorkers'
    | 'answerWait'
    | 'messageWorker'
    | 'lastReply'
    | 'cancelWorker'
  >
  viewWorkers: ViewWorkers
}

type RequestMiddleware = Parameters<ServerExtensionContext['use']>[1]

type WorkerTasksParams = WorkerTaskStoreParams & {
  personOf: (request: Request) => HarnessUser | null
  lists: (caller: HarnessMcpCaller, tool: string) => boolean
}

function inputRequestsOf(waits: WorkerView['waits']): TaskInputRequests {
  return Object.fromEntries(
    waits.map(({ waitId, kind, message }) => {
      return [
        waitId,
        {
          method: 'elicitation/create',
          params: {
            mode: 'form',
            message: message ?? 'The worker waits for a person.',
            requestedSchema: {
              type: 'object',
              properties: {
                answer:
                  kind === 'approval'
                    ? { type: 'string', enum: ['approve', 'reject'] }
                    : { type: 'string' }
              },
              required: ['answer']
            }
          }
        }
      ]
    })
  )
}

function resultOf({ name, outcome, report }: ListedWorker): CallToolResult {
  return {
    content: [
      {
        type: 'text',
        text: report ?? `${name} ended its task: ${outcome?.value}.`
      }
    ],
    structuredContent: {
      worker: { name },
      outcome: outcome?.value,
      ...(outcome?.cause === undefined ? {} : { cause: outcome.cause }),
      ...(report === undefined ? {} : { report })
    },
    isError: outcome?.value === 'blocked'
  }
}

function detailedTaskOf(
  worker: ListedWorker,
  waits: WorkerView['waits']
): DetailedTask {
  const task = {
    taskId: worker.threadId,
    createdAt: new Date(worker.createdAt).toISOString(),
    lastUpdatedAt: new Date(worker.updatedAt).toISOString(),
    ttlMs: null,
    pollIntervalMs: POLL_INTERVAL_MS
  }
  const isCancelled = (worker.interventions ?? []).some(({ id }) => {
    return id === cancelIdOf(worker.threadId)
  })

  if (worker.outcome !== undefined) {
    return isCancelled
      ? { ...task, status: 'cancelled' }
      : { ...task, status: 'completed', result: resultOf(worker) }
  }

  return waits.length === 0
    ? { ...task, status: 'working' }
    : {
        ...task,
        status: 'input_required',
        inputRequests: inputRequestsOf(waits)
      }
}

function answerIn([waitId, response]: [string, InputResponse]) {
  const answered = elicitedAnswerSchema.safeParse(response)

  if (!answered.success) {
    throw new ProtocolError(
      ProtocolErrorCode.InvalidParams,
      `The answer to ${waitId} does not fit the question of the worker.`
    )
  }

  return answered.data.action === 'accept'
    ? [{ waitId, answer: answered.data.content.answer }]
    : []
}

function workerTaskStore({
  workers,
  viewWorkers
}: WorkerTaskStoreParams): TaskStore {
  const workerOf = async (taskId: string, { principal }: TaskAccess = {}) => {
    const all = await workers.readWorkers(true)

    return all.find(({ threadId, starterId }) => {
      return threadId === taskId && starterId === principal
    })
  }

  const taskOf = async (worker: ListedWorker) => {
    const views = await viewWorkers()
    const view = views.find(({ threadId }) => {
      return threadId === worker.threadId
    })

    return detailedTaskOf(
      worker,
      view === undefined ? [] : await openWaitsOf(view, workers.lastReply)
    )
  }

  const get = async (taskId: string, access?: TaskAccess) => {
    const worker = await workerOf(taskId, access)

    return worker && taskOf(worker)
  }

  return {
    get,
    create: async ({ context, principal }) => {
      const taskId = String(context?.threadId)
      const task = await get(taskId, { principal })

      if (task === undefined) {
        throw new Error(`No worker has the thread ${taskId}.`)
      }

      return task
    },
    update: async (taskId, inputResponses, access) => {
      const worker = await workerOf(taskId, access)

      if (worker?.starterId === undefined) {
        return false
      }

      const { threadId, starterId } = worker
      await Promise.all(
        Object.entries(inputResponses)
          .flatMap(answerIn)
          .map(({ waitId, answer }) => {
            return answerReplyOrWait({
              workers,
              threadId,
              waitId,
              person: { id: starterId },
              answer,
              inputId: `task:${waitId}`
            })
          })
      )

      return true
    },
    cancel: async (taskId, access) => {
      const worker = await workerOf(taskId, access)

      if (worker?.starterId === undefined) {
        return false
      }

      const { threadId, starterId } = worker
      await workers.cancelWorker({ threadId, person: { id: starterId } })

      return true
    }
  }
}

export function workerTasks({
  workers,
  viewWorkers,
  personOf,
  lists
}: WorkerTasksParams): ServerExtension {
  const callerOf = ({ http }: ServerContext) => {
    const person = http?.req && personOf(http.req)

    if (!person) {
      throw new ProtocolError(
        ProtocolErrorCode.InvalidRequest,
        'This server serves people only.'
      )
    }

    return { user: person, request: http.req }
  }
  const refuseUnlessListed = (tool: string): RequestMiddleware => {
    return (request, context, next) => {
      if (!lists(callerOf(context), tool)) {
        throw new ProtocolError(
          ProtocolErrorCode.InvalidRequest,
          'This connection reads only: it changes no worker.'
        )
      }

      return next(request, context)
    }
  }
  const tasks = new TasksExtension(workerTaskStore({ workers, viewWorkers }), {
    defaultTtlMs: null,
    principal: (context) => {
      return callerOf(context).user.id
    }
  })

  return {
    id: tasks.id,
    setup: (extension) => {
      extension.use('tasks/update', refuseUnlessListed(ANSWER_WORKER))
      extension.use('tasks/cancel', refuseUnlessListed(STOP_WORKER))
      tasks.setup(extension)
      extension.use('tools/call', async (request, context, next) => {
        const result = await next(request, context)
        const started = startedWorkerSchema.safeParse(result)

        if (
          request.params?.name !== START_WORKER ||
          !declaresTasksExtension(context) ||
          !started.success
        ) {
          return result
        }

        const { name } = started.data.structuredContent.worker
        const live = await workers.listWorkers()
        const worker = live.find((candidate) => {
          return (
            candidate.name === name &&
            candidate.starterId === callerOf(context).user.id
          )
        })

        return worker === undefined
          ? result
          : tasks.create(context, { context: { threadId: worker.threadId } })
      })
    }
  }
}
