import { z } from 'zod'
import {
  EventType,
  type ChatMiddleware,
  type Interrupt,
  type StreamChunk
} from '@tanstack/ai'
import { waitKind } from '@tanstack/ai-harness'
import { scrubSecrets } from '@tanstack/ai/byok'
import type { WorkerLog } from '#/workers/named-worker.ts'

const commandSchema = z.object({ command: z.string() })

export function pausedInterrupts(chunk: StreamChunk): Interrupt[] | undefined {
  return chunk.type === EventType.RUN_FINISHED &&
    chunk.outcome?.type === 'interrupt'
    ? chunk.outcome.interrupts
    : undefined
}

export function turnLogs(
  logOfTurn: () => WorkerLog,
  secretValues: readonly string[]
): ChatMiddleware {
  return {
    name: 'workcell/worker-turn-logs',
    onBeforeToolCall: (_ctx, { args }) => {
      const call = commandSchema.safeParse(args)

      if (call.success) {
        logOfTurn().info(
          { command: scrubSecrets(call.data.command, secretValues) },
          'bash call'
        )
      }
    },
    onChunk: (_ctx, chunk) => {
      for (const interrupt of pausedInterrupts(chunk) ?? []) {
        logOfTurn().info(
          { kind: waitKind(interrupt), question: interrupt.message },
          'worker waits for a person'
        )
      }
    }
  }
}
