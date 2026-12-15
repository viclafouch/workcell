import { z } from 'zod'
import {
  CallToolResultV2Schema,
  CancelTaskRequestV2Schema,
  GetTaskRequestV2Schema,
  InputRequestsV2Schema,
  hasTaskClientCapabilityV2,
  TASKS_EXTENSION_ID_V2,
  UpdateTaskRequestV2Schema,
  type DetailedTaskV2
} from '@modelcontextprotocol/ext-tasks/core/v2'
import {
  MissingRequiredClientCapabilityError,
  ProtocolError,
  ProtocolErrorCode,
  type ServerContext,
  type ServerExtension
} from '@modelcontextprotocol/server'
import type { HarnessUser } from '@tanstack/ai-harness'
import type { ListedWorker } from '#/workers/live-workers.ts'
import { sleepsOnAReply } from '#/workers/worker-reply.ts'
import type { ViewWorkers } from '#/workers/worker-view-reader.ts'
import type { WorkerView } from '#/workers/worker-view.ts'
import { cancelIdOf, type Workers } from '#/workers/workers.ts'

const START_WORKER_TOOL = 'tool_start_worker'

const POLL_INTERVAL_MS = 5000

const REPLY_PREFIX = 'reply-'

const TASK_NOT_FOUND = 'Failed to retrieve task: Task not found'

const startedWorkerSchema = z.object({
  isError: z.literal(true).optional(),
  structuredContent: z
    .object({ worker: z.object({ name: z.string() }) })
    .optional()
})

const elicitedAnswerSchema = z.object({
  action: z.literal('accept'),
  content: z.object({ answer: z.string() })
})

type WorkerTasksParams = {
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
  personOf: (request: Request) => Promise<HarnessUser | null>
}

function speaksTasks(params: unknown, context: ServerContext) {
  return (
    hasTaskClientCapabilityV2(params) ||
    hasTaskClientCapabilityV2({ _meta: context.mcpReq.envelope })
  )
}

function requireTasks(params: unknown, context: ServerContext) {
  if (!speaksTasks(params, context)) {
    throw new MissingRequiredClientCapabilityError({
      requiredCapabilities: { extensions: { [TASKS_EXTENSION_ID_V2]: {} } }
    })
  }
}

function inputRequestsOf(waits: WorkerView['waits']) {
  return InputRequestsV2Schema.parse(
    Object.fromEntries(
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
  )
}

function resultOf({ name, outcome, report }: ListedWorker) {
  return CallToolResultV2Schema.parse({
    resultType: 'complete',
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
  })
}

function detailedTaskOf(
  worker: ListedWorker,
  waits: WorkerView['waits']
): DetailedTaskV2 {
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

export function workerTasks({
  workers,
  viewWorkers,
  personOf
}: WorkerTasksParams): ServerExtension {
  const callerOf = async (context: ServerContext) => {
    const request = context.http?.req
    const person = request === undefined ? null : await personOf(request)

    if (person === null) {
      throw new ProtocolError(
        ProtocolErrorCode.InvalidRequest,
        'This server serves people only.'
      )
    }

    return person
  }
  const workerOfCaller = async (taskId: string, context: ServerContext) => {
    const [person, all] = await Promise.all([
      callerOf(context),
      workers.readWorkers(true)
    ])
    const worker = all.find(({ threadId }) => {
      return threadId === taskId
    })

    if (worker === undefined || worker.starterId !== person.id) {
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, TASK_NOT_FOUND)
    }

    return { person, worker }
  }
  const waitsOf = async (worker: ListedWorker) => {
    const views = await viewWorkers()
    const view = views.find(({ threadId }) => {
      return threadId === worker.threadId
    })

    if (view === undefined || !sleepsOnAReply(view)) {
      return view?.waits ?? []
    }

    const reply = await workers.lastReply(worker.threadId)

    return [
      {
        waitId: `${REPLY_PREFIX}${worker.updatedAt}`,
        kind: 'question' as const,
        message: reply ?? `${worker.name} waits for your reply.`
      }
    ]
  }
  const taskOf = async (worker: ListedWorker) => {
    return detailedTaskOf(worker, await waitsOf(worker))
  }

  return {
    id: TASKS_EXTENSION_ID_V2,
    setup: (extension) => {
      extension.use('tools/call', async (request, context, next) => {
        const result = await next(request, context)
        const started = startedWorkerSchema.safeParse(result)

        if (
          request.params?.name !== START_WORKER_TOOL ||
          !speaksTasks(request.params, context) ||
          !started.success ||
          started.data.isError === true ||
          started.data.structuredContent === undefined
        ) {
          return result
        }

        const { name } = started.data.structuredContent.worker
        const [person, live] = await Promise.all([
          callerOf(context),
          workers.listWorkers()
        ])
        const worker = live.find((candidate) => {
          return candidate.name === name && candidate.starterId === person.id
        })

        return worker === undefined
          ? result
          : { resultType: 'task', ...(await taskOf(worker)) }
      })
      extension.setRequestHandler(
        'tasks/get',
        { params: GetTaskRequestV2Schema.shape.params },
        async (params, context) => {
          requireTasks(params, context)
          const { worker } = await workerOfCaller(params.taskId, context)

          return { resultType: 'complete', ...(await taskOf(worker)) }
        }
      )
      extension.setRequestHandler(
        'tasks/update',
        {
          params: UpdateTaskRequestV2Schema.shape.params.pick({ taskId: true })
        },
        async (params, context) => {
          requireTasks(params, context)
          const { person, worker } = await workerOfCaller(
            params.taskId,
            context
          )

          await Promise.all(
            Object.entries(context.mcpReq.inputResponses ?? {}).map(
              async ([waitId, response]) => {
                const accepted = elicitedAnswerSchema.safeParse(response)

                if (!accepted.success) {
                  return false
                }

                const { answer } = accepted.data.content

                if (waitId.startsWith(REPLY_PREFIX)) {
                  await workers.messageWorker({
                    threadId: worker.threadId,
                    sender: person,
                    inputId: `task:${waitId}`,
                    message: answer
                  })

                  return true
                }

                return workers.answerWait({
                  threadId: worker.threadId,
                  waitId,
                  person,
                  answer
                })
              }
            )
          )

          return { resultType: 'complete' }
        }
      )
      extension.setRequestHandler(
        'tasks/cancel',
        { params: CancelTaskRequestV2Schema.shape.params },
        async (params, context) => {
          requireTasks(params, context)
          const { person, worker } = await workerOfCaller(
            params.taskId,
            context
          )
          await workers.cancelWorker({ threadId: worker.threadId, person })

          return { resultType: 'complete' }
        }
      )
    }
  }
}
