import { z } from 'zod'
import { toolDefinition } from '@tanstack/ai'
import { definePlugin, PermissionRules } from '@tanstack/ai-harness'
import type { IsStarter } from '#/host/allowed-senders.ts'
import {
  freePlacesLine,
  NO_QUEUED_TICKET,
  ORCHESTRATOR_TOOLS_TEXT,
  queuedLine,
  senderPrompt,
  waysInPrompt
} from '#/prompts/orchestrator.ts'
import type { Workers } from '#/workers/workers.ts'
import type { WaysIn } from './ways-in.ts'
import { LIST_WORKERS, WORKER_TOOL_NAMES } from './worker-tools.ts'

const TOOLS_PLUGIN = 'workcell/orchestrator-tools'

const LIST_QUEUE = 'list_queue'

const WORKER_ACTIONS = WORKER_TOOL_NAMES.filter((name) => {
  return name !== LIST_WORKERS
})

type OrchestratorToolsParams = {
  workers: Workers
  waysIn: WaysIn
  isStarter: IsStarter
}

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
