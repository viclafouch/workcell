import { z } from 'zod'
import {
  combineStrategies,
  defineAgent,
  EventType,
  maxIterations,
  untilFinishReason,
  type AnyTextAdapter,
  type AnyTool,
  type ChatMiddleware,
  type StreamChunk
} from '@tanstack/ai'
import { definePlugin } from '@tanstack/ai-harness'
import type { ModelPricing } from '#/budget/spending.ts'
import { SUBAGENT_TEXT } from '#/prompts/worker.ts'
import { FINISH_TASK } from '#/workers/turn/finish-task.ts'

const SUBAGENT_PLUGIN = 'workcell/subagent'

export const SUBAGENT_TOOL_NAME = 'subagent'

const MAX_SUBAGENT_MODEL_CALLS = 50

const WORKER_ONLY_TOOLS = new Set<unknown>([FINISH_TASK, 'question'])

const subagentRunSchema = z.object({
  toolCallId: z.string().optional(),
  task: z.string(),
  model: z.string(),
  outcome: z.enum(['waiting', 'finished', 'error']),
  error: z.string().optional(),
  modelCalls: z.number(),
  promptTokens: z.number(),
  completionTokens: z.number(),
  cachedTokens: z.number(),
  totalTokens: z.number(),
  costUsd: z.number(),
  startedAt: z.number(),
  endedAt: z.number().optional()
})

export type SubagentRun = z.infer<typeof subagentRunSchema>

export const subagentInputSchema = z.object({
  task: z.string().describe(SUBAGENT_TEXT.task),
  skill: z.string().optional().describe(SUBAGENT_TEXT.skill)
})

const subagentLedgerSchema = z.object({
  runs: z.record(z.string(), subagentRunSchema)
})

type SubagentLedger = z.infer<typeof subagentLedgerSchema>

type OpenRun = Omit<SubagentRun, 'outcome' | 'error' | 'endedAt'>

type WorkerSubagentParams = {
  adapter: AnyTextAdapter
  pricing: Pick<ModelPricing, 'costOfCall'>
}

export function subagentRunsOf(plugins: Record<string, unknown>) {
  return (
    subagentLedgerSchema.safeParse(plugins[SUBAGENT_PLUGIN]).data?.runs ?? {}
  )
}

function endOf(chunk: StreamChunk) {
  if (chunk.type === EventType.SUBAGENT_FINISHED) {
    return {
      subagentRunId: chunk.subagentRunId,
      outcome:
        chunk.outcome?.type === 'suspended'
          ? ('waiting' as const)
          : ('finished' as const)
    }
  }

  if (chunk.type === EventType.SUBAGENT_ERROR) {
    return {
      subagentRunId: chunk.subagentRunId,
      outcome: 'error' as const,
      error: chunk.message
    }
  }

  return null
}

function freshRun(): OpenRun {
  return {
    task: '',
    model: '',
    modelCalls: 0,
    promptTokens: 0,
    completionTokens: 0,
    cachedTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    startedAt: Temporal.Now.instant().epochMilliseconds
  }
}

function goOn(saved: SubagentRun | undefined, run: OpenRun): OpenRun {
  if (saved === undefined) {
    return run
  }

  return {
    toolCallId: saved.toolCallId ?? run.toolCallId,
    task: saved.task,
    model: saved.model,
    modelCalls: saved.modelCalls + run.modelCalls,
    promptTokens: saved.promptTokens + run.promptTokens,
    completionTokens: saved.completionTokens + run.completionTokens,
    cachedTokens: saved.cachedTokens + run.cachedTokens,
    totalTokens: saved.totalTokens + run.totalTokens,
    costUsd: saved.costUsd + run.costUsd,
    startedAt: saved.startedAt
  }
}

export function workerSubagent({ adapter, pricing }: WorkerSubagentParams) {
  return definePlugin({
    name: SUBAGENT_PLUGIN,
    setup: (setupContext) => {
      const ledger = setupContext.state<SubagentLedger>({ runs: {} })
      const openRuns = new Map<string, OpenRun>()
      let turnTools: readonly AnyTool[] | null = null

      const openRun = (subagentRunId: string) => {
        return openRuns.getOrInsertComputed(subagentRunId, freshRun)
      }

      const countChildCall: ChatMiddleware = {
        name: `${SUBAGENT_PLUGIN}/usage`,
        onStart: ({ subagentRunId, model }) => {
          if (subagentRunId !== undefined) {
            openRun(subagentRunId).model = model
          }
        },
        onUsage: ({ subagentRunId, model }, usage) => {
          if (subagentRunId === undefined) {
            return
          }

          const run = openRun(subagentRunId)
          run.modelCalls += 1
          run.promptTokens += usage.promptTokens
          run.completionTokens += usage.completionTokens
          run.cachedTokens += usage.promptTokensDetails?.cachedTokens ?? 0
          run.totalTokens += usage.totalTokens
          run.costUsd += pricing.costOfCall(model, usage)
        }
      }

      const recordChildEnd: ChatMiddleware = {
        name: `${SUBAGENT_PLUGIN}/ledger`,
        onChunk: async (_chat, chunk) => {
          if (chunk.type === EventType.SUBAGENT_STARTED) {
            openRun(chunk.subagentRunId).toolCallId = chunk.parentToolCallId

            return
          }

          const end = endOf(chunk)

          if (end === null) {
            return
          }

          const { subagentRunId, ...outcome } = end
          const run = openRuns.get(subagentRunId)
          openRuns.delete(subagentRunId)
          await ledger.update((current) => {
            const saved = current.runs[subagentRunId]

            if (run === undefined && saved?.outcome !== 'waiting') {
              return current
            }

            return {
              runs: {
                ...current.runs,
                [subagentRunId]: {
                  ...goOn(saved, run ?? freshRun()),
                  ...outcome,
                  ...(outcome.outcome === 'waiting'
                    ? {}
                    : { endedAt: Temporal.Now.instant().epochMilliseconds })
                }
              }
            }
          })
        }
      }

      return {
        prepareTools: ({ tools }) => {
          turnTools = tools.filter(({ name }) => {
            return !WORKER_ONLY_TOOLS.has(name)
          })

          return tools
        },
        middleware: [recordChildEnd],
        agentMiddleware: [countChildCall],
        subagents: [
          defineAgent({
            name: SUBAGENT_TOOL_NAME,
            description: SUBAGENT_TEXT.description,
            inputSchema: subagentInputSchema,
            run: (child) => {
              openRun(child.subagentRunId).task = child.input.task

              if (turnTools === null) {
                throw new Error(SUBAGENT_TEXT.noTurn)
              }

              return child.chat({
                adapter,
                messages: [{ role: 'user', content: child.input.task }],
                tools: [...turnTools],
                agentLoopStrategy: combineStrategies([
                  maxIterations(MAX_SUBAGENT_MODEL_CALLS),
                  untilFinishReason(['length'])
                ])
              })
            }
          })
        ]
      }
    }
  })
}
