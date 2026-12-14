import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import {
  definePlugin,
  PermissionRules,
  type HarnessRunContext
} from '@tanstack/ai-harness'
import type { IsStarter } from '#/host/allowed-senders.ts'
import {
  freePlacesLine,
  inLineRefusal,
  NO_QUEUED_TICKET,
  ORCHESTRATOR_TOOLS_TEXT,
  queuedLine,
  repositoryChoice,
  senderPrompt,
  STARTER_RULE,
  waysInPrompt
} from '#/prompts/orchestrator.ts'
import { sleepsOnAReply } from '#/workers/worker-reply.ts'
import type { ViewWorkers } from '#/workers/worker-view-reader.ts'
import { workerViewSchema } from '#/workers/worker-view.ts'
import type { Workers } from '#/workers/workers.ts'
import type { WaysIn } from './ways-in.ts'

const TOOLS_PLUGIN = 'workcell/orchestrator-tools'

const LIST_WORKERS = 'list_workers' as const

const LIST_QUEUE = 'list_queue'

export const WORKER_TOOL_NAMES = [
  LIST_WORKERS,
  'start_worker',
  'message_worker',
  'stop_worker',
  'answer_worker'
] as const

const WORKER_ACTIONS = WORKER_TOOL_NAMES.filter((name) => {
  return name !== LIST_WORKERS
})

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

function busyLine(workers: LiveWorkers, subject: string | undefined) {
  const busy = workers.find((worker) => {
    return subject !== undefined && worker.subject === subject
  })

  return busy === undefined || subject === undefined
    ? ''
    : ` ${busy.name} already works on ${subject}: follow it in its thread.`
}

function starterOnlyRefusal(action: string) {
  return `The user of this message may not ${action}. ${STARTER_RULE} Ask an allowed starter to do it.`
}

export function workerTools({
  workers,
  waysIn,
  viewWorkers,
  isStarter,
  repositories
}: WorkerToolsParams) {
  const liveWorkerNamed = async (name: string) => {
    const live = await workers.listWorkers()
    const worker = live.find((candidate) => {
      return candidate.name.toLowerCase() === name.toLowerCase()
    })

    if (worker === undefined) {
      const names = live.map((candidate) => {
        return candidate.name
      })

      throw new Error(
        names.length === 0
          ? `No live worker is named ${name}: no worker runs now.`
          : `No live worker is named ${name}. The live workers: ${names.join(', ')}.`
      )
    }

    return worker
  }

  const listWorkers = toolDefinition({
    name: LIST_WORKERS,
    description: ORCHESTRATOR_TOOLS_TEXT.listWorkers,
    replay: 'safe',
    inputSchema: z.strictObject({}),
    outputSchema: z.object({
      workers: z.array(
        workerSummarySchema.extend({ lastReply: z.string().optional() })
      ),
      you: z.object({ isAllowedStarter: z.boolean() })
    }),
    metadata: {
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false
      }
    }
  }).server<HarnessRunContext>(async (_input, { context }) => {
    const views = await viewWorkers()

    return {
      workers: await Promise.all(
        views.map(async (view) => {
          return {
            ...workerSummarySchema.parse(view),
            lastReply: sleepsOnAReply(view)
              ? await workers.lastReply(view.threadId)
              : undefined
          }
        })
      ),
      you: { isAllowedStarter: isStarter(context.run.user) }
    }
  })

  const startWorker = toolDefinition({
    name: 'start_worker',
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
      budgetUsd: z.number().optional()
    }),
    metadata: {
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      }
    }
  }).server<HarnessRunContext>(
    async ({ repository, task, subject }, { context, toolCallId }) => {
      const starter = context.run.user

      if (!isStarter(starter)) {
        const live = await workers.listWorkers()

        throw new Error(
          `${starterOnlyRefusal('start work')}${busyLine(live, subject)}`
        )
      }

      const queued = await waysIn.queued()
      const inLine = queued.find(({ ticket }) => {
        return ticket.key === subject
      })

      if (inLine !== undefined) {
        throw new Error(inLineRefusal(subject, inLine.tracker))
      }

      const { threadId, name, isNew } = await workers.startWorker({
        starter,
        repository,
        task,
        subject,
        originThreadId: context.run.threadId,
        inputId: context.run.idempotencyKey('start_worker', toolCallId)
      })
      const views = await viewWorkers()
      const view = views.find((candidate) => {
        return candidate.threadId === threadId
      })

      return {
        worker: { name, repository, subject },
        isNew,
        budgetUsd: view?.budgetUsd
      }
    }
  )

  const messageWorker = toolDefinition({
    name: 'message_worker',
    description: ORCHESTRATOR_TOOLS_TEXT.messageWorker,
    replay: 'safe',
    inputSchema: z.strictObject({
      name: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.name),
      message: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.message)
    }),
    outputSchema: z.object({ worker: workerHandleSchema }),
    metadata: {
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      }
    }
  }).server<HarnessRunContext>(
    async ({ name, message }, { context, toolCallId }) => {
      const sender = context.run.user

      if (!isStarter(sender)) {
        throw new Error(starterOnlyRefusal('steer a worker'))
      }

      const worker = await liveWorkerNamed(name)
      await workers.messageWorker({
        threadId: worker.threadId,
        sender,
        inputId: context.run.idempotencyKey('message_worker', toolCallId),
        message
      })

      return { worker: { name: worker.name } }
    }
  )

  const stopWorker = toolDefinition({
    name: 'stop_worker',
    description: ORCHESTRATOR_TOOLS_TEXT.stopWorker,
    inputSchema: z.strictObject({
      name: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.name)
    }),
    outputSchema: z.object({
      worker: workerHandleSchema,
      stopped: z.boolean()
    }),
    metadata: {
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      }
    }
  }).server<HarnessRunContext>(async ({ name }, { context }) => {
    const { user } = context.run

    if (!isStarter(user)) {
      throw new Error(starterOnlyRefusal('stop a worker'))
    }

    const worker = await liveWorkerNamed(name)
    const stopped = await workers.stopWorker({
      threadId: worker.threadId,
      user
    })

    return { worker: { name: worker.name }, stopped }
  })

  const answerWorker = toolDefinition({
    name: 'answer_worker',
    description: ORCHESTRATOR_TOOLS_TEXT.answerWorker,
    inputSchema: z.strictObject({
      name: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.name),
      waitId: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.waitId),
      answer: z.string().describe(ORCHESTRATOR_TOOLS_TEXT.answer)
    }),
    outputSchema: z.object({
      worker: workerHandleSchema,
      answered: z.boolean()
    }),
    metadata: {
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    }
  }).server<HarnessRunContext>(
    async ({ name, waitId, answer }, { context }) => {
      const { user } = context.run

      if (!isStarter(user)) {
        throw new Error(starterOnlyRefusal('answer a worker'))
      }

      const worker = await liveWorkerNamed(name)
      const views = await viewWorkers()
      const waitIds = (
        views.find(({ threadId }) => {
          return threadId === worker.threadId
        })?.waits ?? []
      ).map((wait) => {
        return wait.waitId
      })

      if (!waitIds.includes(waitId)) {
        throw new Error(
          waitIds.length === 0
            ? `${worker.name} has no open wait: it waits for nobody now.`
            : `${worker.name} has no open wait ${waitId}. Its open waits: ${waitIds.join(', ')}.`
        )
      }

      const answered = await workers.answerWait({
        threadId: worker.threadId,
        waitId,
        person: user,
        answer
      })

      return { worker: { name: worker.name }, answered }
    }
  )

  return [listWorkers, startWorker, messageWorker, stopWorker, answerWorker]
}

type OrchestratorToolsParams = Pick<
  WorkerToolsParams,
  'workers' | 'waysIn' | 'isStarter'
>

export function orchestratorTools({
  workers,
  waysIn,
  isStarter
}: OrchestratorToolsParams) {
  return definePlugin({
    name: TOOLS_PLUGIN,
    setup: () => {
      const listQueue = toolDefinition({
        name: LIST_QUEUE,
        description: ORCHESTRATOR_TOOLS_TEXT.listQueue,
        replay: 'safe',
        inputSchema: z.object({})
      }).server(async () => {
        const [queued, freePlaces] = await Promise.all([
          waysIn.queued(),
          workers.freePlaces()
        ])

        return [
          ...(queued.length === 0
            ? [NO_QUEUED_TICKET]
            : queued.map(queuedLine)),
          freePlacesLine(freePlaces)
        ].join('\n')
      })

      return {
        tools: [listQueue],
        prompts: [
          ...(waysIn.facts().length === 0
            ? []
            : [
                {
                  id: `${TOOLS_PLUGIN}:ways-in`,
                  placement: 'context' as const,
                  text: () => {
                    return waysInPrompt(waysIn.facts())
                  }
                }
              ]),
          {
            id: `${TOOLS_PLUGIN}:sender`,
            placement: 'context',
            text: ({ run }) => {
              return senderPrompt(run.user, isStarter)
            }
          }
        ],
        contribute: [
          ...[LIST_WORKERS, LIST_QUEUE].map((tool) => {
            return PermissionRules.item({
              tool,
              decision: 'allow',
              kind: 'read'
            })
          }),
          ...WORKER_ACTIONS.map((tool) => {
            return PermissionRules.item({ tool, decision: 'allow' })
          })
        ]
      }
    }
  })
}
